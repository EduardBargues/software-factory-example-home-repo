#!/usr/bin/env node

import { run, claudeCode } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { buildExploreReport, exploreJsonSchema, VERDICTS } from "./explore-report.ts";
import { gh } from "./gh.ts";
import { handOffOf } from "./hand-off.ts";
import { settingsOrExit } from "./local-settings.ts";
import { recordRunOnExit, repoOf } from "./run-summary.ts";
import { hubSkills } from "./sandbox-provisioning.ts";
import { renderTicketIndex, TICKET_INDEX_FIELDS, TICKET_INDEX_LIMIT } from "./ticket-index.ts";

const SETTINGS = settingsOrExit("explore");
const STACK = "python";

const HERE = dirname(fileURLToPath(import.meta.url));

const REPO_ROOT = resolve(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd());
const CONFIG_DIR = resolve(process.env.SANDCASTLE_CONFIG_DIR ?? join(REPO_ROOT, ".sandcastle"));
const PROMPT_FILE = resolve(
  process.env.SANDCASTLE_PROMPT ?? join(HERE, "..", "prompts", STACK, "explore.prompt.md"),
);

try {
  process.loadEnvFile(join(CONFIG_DIR, ".env"));
} catch {}

function parseArgs(argv: string[]): { post: boolean; repo: string | null; issue: string } {
  const out: { post: boolean; repo: string | null; issue: string | null } = {
    post: false,
    repo: null,
    issue: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--post") out.post = true;
    else if (a === "--repo") out.repo = argv[++i] ?? null;
    else if (a !== undefined && /^\d+$/.test(a)) out.issue = a;
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  const issue = out.issue;
  if (!issue) {
    console.error("Usage: node run-explore.ts <issue-number> [--post] [--repo owner/name]");
    process.exit(2);
  }
  return { ...out, issue };
}

const { issue, post, repo } = parseArgs(process.argv.slice(2));
const repoArgs = repo ? ["--repo", repo] : [];

const { title, body, number, url } = JSON.parse(
  gh(["issue", "view", issue, ...repoArgs, "--json", "title,body,number,url"]),
);
const runRecord = recordRunOnExit({
  task: "explore",
  repo: repoOf(url),
  target: { kind: "issue", number },
  model: SETTINGS.model,
  posted: post,
  dir: join(CONFIG_DIR, "logs"),
});

const ticket = `# Ticket #${number}\n\n## Title\n${title ?? ""}\n\n## Body\n${body ?? ""}\n`;
mkdirSync(join(REPO_ROOT, ".factory"), { recursive: true });
writeFileSync(join(REPO_ROOT, ".factory", "ticket.md"), ticket, "utf8");
const others = gh([
  "issue",
  "list",
  ...repoArgs,
  "--state",
  "all",
  "--limit",
  String(TICKET_INDEX_LIMIT),
  "--json",
  TICKET_INDEX_FIELDS,
]);
writeFileSync(
  join(REPO_ROOT, ".factory", "tickets.md"),
  renderTicketIndex(JSON.parse(others), number, new Date()),
  "utf8",
);

const authEnv: Record<string, string> = {};
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"]) {
  const v = process.env[k];
  if (v) authEnv[k] = v;
}
if (Object.keys(authEnv).length === 0) {
  console.error(
    "[explore] No sandbox credential found. The Seatbelt sandbox can't use your\n" +
      "Keychain login — it needs a token in the environment. On the host, run:\n" +
      "    claude setup-token            # then: export CLAUDE_CODE_OAUTH_TOKEN=<token>  (subscription)\n" +
      "  or export ANTHROPIC_API_KEY=<key>   (API billing).\n" +
      "Then re-run. (Source it from your secret manager — do not hardcode or commit it.)",
  );
  process.exit(3);
}

console.error(`[explore] issue #${number} — sandcastle Seatbelt sandbox, model ${SETTINGS.model}…`);
const skills = hubSkills(HERE);
const result = await run({
  agent: claudeCode(SETTINGS.model, {
    permissionMode: SETTINGS.permissionMode,
    maxTurns: SETTINGS.maxTurns,
    extraArgs: [
      "--allowedTools",
      SETTINGS.allowedTools.join(" "),
      "--disallowedTools",
      SETTINGS.deniedTools.join(" "),
      ...skills.args,
      "--json-schema",
      exploreJsonSchema,
    ],
  }),
  sandbox: seatbelt({ env: authEnv, mounts: [skills.mount] }),
  cwd: REPO_ROOT,
  branchStrategy: { type: "branch", branch: `sandcastle-explore/issue-${number}` },
  copyToWorktree: [".factory/ticket.md", ".factory/tickets.md"],
  promptFile: PROMPT_FILE,
  maxIterations: 1,
});

runRecord.session(result);
const report = buildExploreReport(result.stdout ?? "", { repoRoot: REPO_ROOT, home: homedir() });
if (!report.ok) {
  console.error(
    `[explore] issue #${number}: the agent's report is INVALID — nothing posted, no label applied:`,
  );
  for (const e of report.errors) console.error(`  - ${e}`);
  runRecord.fail(`invalid report: ${report.errors.join("; ")}`);
  process.exit(1);
}
const value = report.verdict;
runRecord.end("verdict", value);

console.log(`\n===== REPORT (issue #${number}) =====\n`);
console.log(report.comment);
console.log("\n======================================\n");

if (post) {
  const footer = "\n\n<sub>— local sandcastle explore runner (coexisting pilot)</sub>";
  const handOff = handOffOf(value);
  const body = report.comment + handOff.note + footer;
  gh(["issue", "comment", issue, ...repoArgs, "--body", body], { create: true });

  gh(["issue", "edit", issue, ...repoArgs, "--add-label", "sf:local"]);
  for (const v of VERDICTS) {
    if (v === value) continue;
    try {
      gh(["issue", "edit", issue, ...repoArgs, "--remove-label", `verdict:${v}`]);
    } catch {}
  }
  gh(["issue", "edit", issue, ...repoArgs, "--add-label", `verdict:${value}`]);
  if (handOff.label) gh(["issue", "edit", issue, ...repoArgs, "--add-label", handOff.label]);
  console.error(`[explore] posted comment + labels to #${number} (verdict:${value}).`);
} else {
  console.error("[explore] dry run — nothing posted. Re-run with --post to comment.");
}
