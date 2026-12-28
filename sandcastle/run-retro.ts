#!/usr/bin/env node

import { run } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { gh } from "./gh.ts";
import { localAgent, settingsOrExit } from "./local-agent.ts";
import { plainLine } from "./report-core.ts";
import {
  checkRetroReport,
  fileRetroReport,
  renderRetroReport,
  retroJsonSchema,
  stageRetro,
} from "./interface.ts";
import { describeMissing } from "./retro-report.ts";
import { recordRunOnExit } from "./run-summary.ts";
import { hubSkills } from "./sandbox-provisioning.ts";

const SETTINGS = settingsOrExit("retro");
const STACK = "python";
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

const repo =
  repoArg ?? gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).trim();
const prNumber = Number(prArg);

const runRecord = recordRunOnExit({
  task: "retro",
  repo,
  target: { kind: "pr", number: prNumber },
  model: SETTINGS.model,
  posted: post,
  dir: LOGS_DIR,
});

const staging = await stageRetro(
  { repo, pr: prNumber, willPost: post },
  { github: fetch, stagedFilesFolder: join(REPO_ROOT, STAGE), localRunsFolder: LOGS_DIR },
);
if (staging.kind !== "staged") {
  console.error(`[retro] stopped before the agent ran: ${staging.reason}`);
  runRecord.fail(plainLine(staging.reason));
  process.exit(1);
}
const { cycle } = staging;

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

console.error(`[retro] PR #${prNumber} — sandcastle Seatbelt sandbox, model ${SETTINGS.model}…`);
const skills = hubSkills(HERE);
const result = await run({
  agent: localAgent(SETTINGS, [...skills.args, "--json-schema", retroJsonSchema]),
  sandbox: seatbelt({ env: authEnv, mounts: [skills.mount] }),
  cwd: REPO_ROOT,
  branchStrategy: { type: "branch", branch: `sandcastle-retro/pr-${prNumber}` },
  copyToWorktree: [STAGE],
  promptFile: PROMPT_FILE,
  maxIterations: 1,
});

runRecord.session(result);
const report = checkRetroReport(
  { output: result.stdout ?? "", repo: cycle.repo },
  { checkout: REPO_ROOT, home: homedir() },
);
if (report.kind === "invalid") {
  console.error(`[retro] PR #${prNumber}: the agent's retro report is INVALID — nothing filed:`);
  for (const e of report.errors) console.error(`  - ${e}`);
  runRecord.fail(plainLine(`invalid report: ${report.errors.join("; ")}`));
  process.exit(1);
}

console.log(`\n===== RETRO REPORT (PR #${prNumber}) =====\n`);
console.log(renderRetroReport(report.summary, report.proposals));
console.log(
  `\n## Missing runs\n${cycle.missingRuns.length ? cycle.missingRuns.map((run) => `- ${describeMissing(run)}`).join("\n") : "None."}`,
);
console.log("\n==========================================\n");

if (!post) {
  runRecord.end("report", `${report.proposals.length} proposals`);
  console.error("[retro] dry run — filed nothing. Re-run with --post to file the retro ticket.");
  process.exit(0);
}

const { runEnd, ...filing } = await fileRetroReport(
  { cycle, summary: report.summary, ranked: report.proposals },
  { github: fetch },
);
if (filing.kind !== "filed") {
  console.error(`[retro] PR #${prNumber}: ${runEnd.detail}`);
  runRecord.fail(runEnd.detail, { posted: runEnd.posted });
  process.exit(1);
}
runRecord.end(runEnd.outcome, runEnd.detail);
console.error(`[retro] filed ${filing.ticket.url}`);
for (const s of filing.subIssues) console.error(`  - ${s.url}`);
for (const s of filing.recurred) console.error(`  - ${s.url} (seen before: commented)`);
