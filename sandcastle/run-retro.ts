#!/usr/bin/env node

import { run, claudeCode } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { messageOf } from "./errors.ts";
import { gh } from "./gh.ts";
import {
  cycleRuns,
  cycleTargets,
  prOutcome,
  renderPr,
  renderRunsIndex,
  renderTicket,
  ticketOf,
} from "./retro-cycle.ts";
import type {
  Artifact,
  Comment,
  CycleTask,
  Edit,
  Link,
  Pr,
  Ticket,
  TimelineEvent,
  WorkflowRun,
} from "./retro-cycle.ts";
import { postRetro } from "./retro-post.ts";
import { buildRetroReport, retroJsonSchema } from "./retro-report.ts";
import { recordRunOnExit, repoOf } from "./run-summary.ts";
import { hubSkills } from "./sandbox-provisioning.ts";

const MODEL = process.env.SANDCASTLE_RETRO_MODEL ?? "claude-opus-4-8";
const STACK = "python";
const MAX_TURNS = Number(process.env.SANDCASTLE_RETRO_MAX_TURNS ?? 80);

const HERE = dirname(fileURLToPath(import.meta.url));

const REPO_ROOT = resolve(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd());
const CONFIG_DIR = resolve(process.env.SANDCASTLE_CONFIG_DIR ?? join(REPO_ROOT, ".sandcastle"));
const PROMPT_FILE = resolve(
  process.env.SANDCASTLE_PROMPT ?? join(HERE, "..", "prompts", STACK, "retro.prompt.md"),
);
const STAGE = join(".factory", "retro");
const LOGS_DIR = join(CONFIG_DIR, "logs");

try {
  process.loadEnvFile(join(CONFIG_DIR, ".env"));
} catch {}

function parseArgs(argv: string[]): { repo: string | null; pr: string; post: boolean } {
  let repo: string | null = null;
  let pr: string | null = null;
  let post = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dry-run") continue;
    if (a === "--post") post = true;
    else if (a === "--repo") repo = argv[++i] ?? null;
    else if (a !== undefined && /^\d+$/.test(a)) pr = a;
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  if (!pr) {
    console.error("Usage: node run-retro.ts <pr-number> [--repo owner/name] [--post]");
    process.exit(2);
  }
  return { repo, pr, post };
}

const { pr: prArg, repo: repoArg, post } = parseArgs(process.argv.slice(2));
const repoArgs = repoArg ? ["-R", repoArg] : [];
const json = <T>(args: string[]): T => JSON.parse(gh(args)) as T;
const jsonLines = <T>(args: string[]): T[] =>
  gh(args)
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as T);

type RawPr = {
  number: number;
  title: string;
  body: string;
  url: string;
  state: string;
  mergedAt: string | null;
  closedAt: string | null;
  headRefName: string;
  closingIssuesReferences?: { number: number }[];
  commits: {
    oid: string;
    messageHeadline: string;
    committedDate: string;
    authors: { login: string; name: string }[];
  }[];
  comments: { author: { login: string } | null; body: string; createdAt: string }[];
};

const rawPr = json<RawPr>([
  "pr",
  "view",
  prArg,
  ...repoArgs,
  "--json",
  "number,title,body,url,state,mergedAt,closedAt,headRefName,closingIssuesReferences,commits,comments",
]);
const repo = repoOf(rawPr.url);
const [owner, name] = repo.split("/") as [string, string];

const runRecord = recordRunOnExit({
  task: "retro",
  repo,
  target: { kind: "pr", number: rawPr.number },
  model: MODEL,
  posted: post,
  dir: LOGS_DIR,
});

const TIMELINE_JQ =
  '.[] | {event, at: (.created_at // .submitted_at // .author.date), actor: (.actor.login // .user.login // .author.name), label: .label.name, body, source: (if .source.issue then "#\\(.source.issue.number) \\(.source.issue.title)" else null end)}';

const timelineOf = (n: number): TimelineEvent[] =>
  jsonLines<TimelineEvent>([
    "api",
    `repos/${repo}/issues/${n}/timeline`,
    "--paginate",
    "--jq",
    TIMELINE_JQ,
  ]);

const pr: Pr = {
  number: rawPr.number,
  title: rawPr.title,
  body: rawPr.body,
  url: rawPr.url,
  state: rawPr.state,
  mergedAt: rawPr.mergedAt,
  closedAt: rawPr.closedAt,
  headRefName: rawPr.headRefName,
  closingIssues: (rawPr.closingIssuesReferences ?? []).map((r) => r.number),
  commits: rawPr.commits.map((c) => ({
    oid: c.oid,
    headline: c.messageHeadline,
    at: c.committedDate,
    authors: c.authors.map((a) => a.login || a.name),
  })),
  comments: [
    ...rawPr.comments.map((c) => ({
      author: c.author?.login ?? "?",
      body: c.body,
      at: c.createdAt,
    })),
    ...jsonLines<Comment>([
      "api",
      `repos/${repo}/pulls/${rawPr.number}/comments`,
      "--paginate",
      "--jq",
      '.[] | {author: .user.login, body: "On \\(.path): \\(.body)", at: .created_at}',
    ]),
  ].sort((a, b) => a.at.localeCompare(b.at)),
  timeline: timelineOf(rawPr.number).filter((e) => e.event !== "commented"),
};

const TICKET_QUERY = `query($owner:String!,$name:String!,$n:Int!){repository(owner:$owner,name:$name){issue(number:$n){
  number title body state labels(first:50){nodes{name}}
  userContentEdits(last:50){nodes{createdAt editor{login} diff}}
  parent{number title body}
  subIssues(first:50){nodes{number title state}}
  blockedBy(first:50){nodes{number title state}}
  blocking(first:50){nodes{number title state}}}}}`;

type Nodes<T> = { nodes: T[] };
type RawTicket = {
  number: number;
  title: string;
  body: string;
  state: string;
  labels: Nodes<{ name: string }>;
  userContentEdits: Nodes<{
    createdAt: string;
    editor: { login: string } | null;
    diff: string | null;
  }>;
  parent: (Link & { body: string }) | null;
  subIssues: Nodes<Link>;
  blockedBy: Nodes<Link>;
  blocking: Nodes<Link>;
};

function fetchTicket(n: number): Ticket {
  const t = json<{ data: { repository: { issue: RawTicket } } }>([
    "api",
    "graphql",
    "-f",
    `query=${TICKET_QUERY}`,
    "-f",
    `owner=${owner}`,
    "-f",
    `name=${name}`,
    "-F",
    `n=${n}`,
  ]).data.repository.issue;
  const edits: Edit[] = t.userContentEdits.nodes.map((e) => ({
    at: e.createdAt,
    editor: e.editor?.login ?? null,
    diff: e.diff,
  }));
  return {
    number: t.number,
    title: t.title,
    body: t.body,
    state: t.state,
    labels: t.labels.nodes.map((l) => l.name),
    timeline: timelineOf(n),
    edits,
    parent: t.parent ? { number: t.parent.number, title: t.parent.title } : null,
    parentBody: t.parent?.body ?? null,
    subIssues: t.subIssues.nodes,
    blockedBy: t.blockedBy.nodes,
    blocking: t.blocking.nodes,
  };
}

const ticketNumber = ticketOf(pr);
const ticket = ticketNumber === null ? null : fetchTicket(ticketNumber);

const lookupErrors: string[] = [];
const RUN_EVENT: Record<CycleTask, string> = {
  explore: "issues",
  implement: "issues",
  review: "pull_request",
};

function workflowRuns(task: CycleTask): WorkflowRun[] {
  let runs: { databaseId: number; displayTitle: string; conclusion: string; headBranch: string }[];
  try {
    runs = json([
      "run",
      "list",
      "-R",
      repo,
      "-w",
      `agent-${task}`,
      "--event",
      RUN_EVENT[task],
      ...(task === "review" ? ["--branch", pr.headRefName] : []),
      "-L",
      "1000",
      "--json",
      "databaseId,displayTitle,conclusion,headBranch",
    ]);
  } catch (err) {
    lookupErrors.push(
      `${task}: could not list its workflow runs (${messageOf(err).split("\n")[0]})`,
    );
    return [];
  }
  return runs
    .filter((r) => r.conclusion !== "skipped")
    .filter((r) => task === "review" || r.displayTitle === ticket?.title)
    .map((r) => ({ task, id: r.databaseId, conclusion: r.conclusion || "in progress" }));
}

const artifacts = jsonLines<Artifact>([
  "api",
  `repos/${repo}/actions/artifacts?per_page=100`,
  "--paginate",
  "--jq",
  '.artifacts[] | select(.name | startswith("run-")) | {id, name, expired, runId: .workflow_run.id}',
]);

const targets = cycleTargets(ticketNumber, pr.number);
const local = existsSync(LOGS_DIR)
  ? readdirSync(LOGS_DIR).filter((f) => targets.some((t) => f.startsWith(t.prefix)))
  : [];

const runs = cycleRuns({
  ticket: ticketNumber,
  pr: pr.number,
  artifacts,
  workflowRuns: targets.flatMap((t) => workflowRuns(t.task)),
  local,
});

const stageDir = join(REPO_ROOT, STAGE);
rmSync(stageDir, { recursive: true, force: true });
mkdirSync(join(stageDir, "runs", "local"), { recursive: true });

const kept: Artifact[] = [];
const missing = [...lookupErrors, ...runs.missing];
if (ticketNumber === null) missing.unshift("ticket: the PR names no closing issue");
for (const a of runs.kept) {
  try {
    gh([
      "run",
      "download",
      String(a.runId),
      "-R",
      repo,
      "-n",
      a.name,
      "-D",
      join(stageDir, "runs", a.name),
    ]);
    kept.push(a);
  } catch (err) {
    missing.push(`${a.name}: download failed (${messageOf(err).split("\n")[0]})`);
  }
}
for (const f of local) copyFileSync(join(LOGS_DIR, f), join(stageDir, "runs", "local", f));

writeFileSync(
  join(stageDir, "ticket.md"),
  ticket ? renderTicket(ticket) : "# Ticket\n\nNo ticket: the PR names no closing issue.\n",
  "utf8",
);
writeFileSync(join(stageDir, "pr.md"), renderPr(pr), "utf8");
let diff: string;
try {
  diff = gh(["pr", "diff", String(pr.number), "-R", repo]);
} catch (err) {
  diff = "";
  missing.push(`diff: gh pr diff failed (${messageOf(err).split("\n")[0]})`);
}
writeFileSync(join(stageDir, "diff.patch"), diff, "utf8");
writeFileSync(join(stageDir, "runs.md"), renderRunsIndex({ kept, local, missing }), "utf8");

console.error(
  `[retro] PR #${pr.number} — staged ticket #${ticketNumber ?? "?"}, ${kept.length} kept run(s), ${local.length} local run(s), ${missing.length} missing.`,
);

const authEnv: Record<string, string> = {};
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"]) {
  const v = process.env[k];
  if (v) authEnv[k] = v;
}
if (Object.keys(authEnv).length === 0) {
  console.error(
    "[retro] No sandbox credential found. The Seatbelt sandbox can't use your\n" +
      "Keychain login — it needs a token in the environment. On the host, run:\n" +
      "    claude setup-token            # then: export CLAUDE_CODE_OAUTH_TOKEN=<token>  (subscription)\n" +
      "  or export ANTHROPIC_API_KEY=<key>   (API billing).\n" +
      "Then re-run. (Source it from your secret manager — do not hardcode or commit it.)",
  );
  process.exit(3);
}

console.error(`[retro] PR #${pr.number} — sandcastle Seatbelt sandbox, model ${MODEL}…`);
const skills = hubSkills(HERE);
const result = await run({
  agent: claudeCode(MODEL, {
    permissionMode: "plan",
    maxTurns: MAX_TURNS,
    extraArgs: [
      "--allowedTools",
      "Read Grep Glob Skill",
      "--disallowedTools",
      "Bash Edit Write WebFetch WebSearch NotebookEdit",
      ...skills.args,
      "--json-schema",
      retroJsonSchema,
    ],
  }),
  sandbox: seatbelt({ env: authEnv, mounts: [skills.mount] }),
  cwd: REPO_ROOT,
  branchStrategy: { type: "branch", branch: `sandcastle-retro/pr-${pr.number}` },
  copyToWorktree: [STAGE],
  promptFile: PROMPT_FILE,
  maxIterations: 1,
});

runRecord.usage(result);
const report = buildRetroReport(result.stdout ?? "", { repoRoot: REPO_ROOT, home: homedir() });
if (!report.ok) {
  console.error(`[retro] PR #${pr.number}: the agent's retro report is INVALID — nothing filed:`);
  for (const e of report.errors) console.error(`  - ${e}`);
  runRecord.fail(`invalid report: ${report.errors.join("; ")}`);
  process.exit(1);
}

console.log(`\n===== RETRO REPORT (PR #${pr.number}) =====\n`);
console.log(report.body);
console.log(
  `\n## Missing runs\n${missing.length ? missing.map((m) => `- ${m}`).join("\n") : "None."}`,
);
console.log("\n==========================================\n");

if (!post) {
  runRecord.end("report", `${report.proposals.length} proposals`);
  console.error("[retro] dry run — filed nothing. Re-run with --post to file the retro ticket.");
  process.exit(0);
}

let filed: ReturnType<typeof postRetro>;
try {
  filed = postRetro(
    {
      origin: {
        repo,
        ticket: ticket ? { number: ticket.number, title: ticket.title } : null,
        pr: {
          number: pr.number,
          title: pr.title,
          url: pr.url,
          outcome: prOutcome(pr),
        },
        runs: kept.map((a) => ({
          name: a.name,
          run: `https://github.com/${repo}/actions/runs/${a.runId}`,
          artifact: `https://github.com/${repo}/actions/runs/${a.runId}/artifacts/${a.id}`,
        })),
        local,
        missing,
      },
      summary: report.summary,
      proposals: report.proposals,
    },
    gh,
  );
} catch (err) {
  console.error(`[retro] PR #${pr.number}: filing failed — ${messageOf(err)}`);
  runRecord.fail(`filing failed: ${messageOf(err).split("\n")[0]}`);
  process.exit(1);
}
runRecord.end(
  "report",
  `filed ${filed.ticket.url} with ${filed.subIssues.length} sub-issues, ${filed.recurred.length} seen before`,
);
console.error(`[retro] filed ${filed.ticket.url}`);
for (const s of filed.subIssues) console.error(`  - ${s.url}`);
for (const s of filed.recurred) console.error(`  - ${s.url} (seen before: commented)`);
