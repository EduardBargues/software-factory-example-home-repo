import { copyFileSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { messageOf } from "./errors.ts";
import { jsonLines } from "./gh.ts";
import type { Gh } from "./gh.ts";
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
import type { RetroOrigin } from "./retro-post.ts";
import { repoOf } from "./run-summary.ts";

export type RawPr = {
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

export function viewPr(gh: Gh, prArg: string, repoArg: string | null): RawPr {
  const repoArgs = repoArg ? ["-R", repoArg] : [];
  return JSON.parse(
    gh([
      "pr",
      "view",
      prArg,
      ...repoArgs,
      "--json",
      "number,title,body,url,state,mergedAt,closedAt,headRefName,closingIssuesReferences,commits,comments",
    ]),
  ) as RawPr;
}

export function stageRetro(
  gh: Gh,
  rawPr: RawPr,
  { stageDir, logsDir }: { stageDir: string; logsDir: string },
): RetroOrigin {
  const repo = repoOf(rawPr.url);
  const [owner, name] = repo.split("/") as [string, string];
  const json = <T>(args: string[]): T => JSON.parse(gh(args)) as T;
  const lines = <T>(args: string[]): T[] => jsonLines<T>(gh(args));

  const TIMELINE_JQ =
    '.[] | {event, at: (.created_at // .submitted_at // .author.date), actor: (.actor.login // .user.login // .author.name), label: .label.name, body, source: (if .source.issue then "#\\(.source.issue.number) \\(.source.issue.title)" else null end)}';

  const timelineOf = (n: number): TimelineEvent[] =>
    lines<TimelineEvent>([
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
      ...lines<Comment>([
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
    let runs: {
      databaseId: number;
      displayTitle: string;
      conclusion: string;
      headBranch: string;
    }[];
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

  const artifacts = lines<Artifact>([
    "api",
    `repos/${repo}/actions/artifacts?per_page=100`,
    "--paginate",
    "--jq",
    '.artifacts[] | select(.name | startswith("run-")) | {id, name, expired, runId: .workflow_run.id}',
  ]);

  const targets = cycleTargets(ticketNumber, pr.number);
  const local = existsSync(logsDir)
    ? readdirSync(logsDir).filter((f) => targets.some((t) => f.startsWith(t.prefix)))
    : [];

  const runs = cycleRuns({
    ticket: ticketNumber,
    pr: pr.number,
    artifacts,
    workflowRuns: targets.flatMap((t) => workflowRuns(t.task)),
    local,
  });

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
  for (const f of local) copyFileSync(join(logsDir, f), join(stageDir, "runs", "local", f));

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

  return {
    repo,
    ticket: ticket ? { number: ticket.number, title: ticket.title } : null,
    pr: { number: pr.number, title: pr.title, url: pr.url, outcome: prOutcome(pr) },
    runs: kept.map((a) => ({
      name: a.name,
      run: `https://github.com/${repo}/actions/runs/${a.runId}`,
      artifact: `https://github.com/${repo}/actions/runs/${a.runId}/artifacts/${a.id}`,
    })),
    local,
    missing,
  };
}
