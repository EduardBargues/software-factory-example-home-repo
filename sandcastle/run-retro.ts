#!/usr/bin/env node

import { run, claudeCode } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { firstLineOf, messageOf } from "./errors.ts";
import { gh } from "./gh.ts";
import { postRetro } from "./retro-post.ts";
import type { Posted } from "./retro-post.ts";
import { stageRetro, viewPr } from "./retro-stage.ts";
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

const rawPr = viewPr(gh, prArg, repoArg);
const repo = repoOf(rawPr.url);

const runRecord = recordRunOnExit({
  task: "retro",
  repo,
  target: { kind: "pr", number: rawPr.number },
  model: MODEL,
  posted: post,
  dir: LOGS_DIR,
});

const origin = stageRetro(gh, rawPr, { stageDir: join(REPO_ROOT, STAGE), logsDir: LOGS_DIR });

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

console.error(`[retro] PR #${rawPr.number} — sandcastle Seatbelt sandbox, model ${MODEL}…`);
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
  branchStrategy: { type: "branch", branch: `sandcastle-retro/pr-${rawPr.number}` },
  copyToWorktree: [STAGE],
  promptFile: PROMPT_FILE,
  maxIterations: 1,
});

runRecord.usage(result);
const report = buildRetroReport(result.stdout ?? "", { repoRoot: REPO_ROOT, home: homedir() });
if (!report.ok) {
  console.error(
    `[retro] PR #${rawPr.number}: the agent's retro report is INVALID — nothing filed:`,
  );
  for (const e of report.errors) console.error(`  - ${e}`);
  runRecord.fail(`invalid report: ${report.errors.join("; ")}`);
  process.exit(1);
}

console.log(`\n===== RETRO REPORT (PR #${rawPr.number}) =====\n`);
console.log(report.body);
console.log(
  `\n## Missing runs\n${origin.missing.length ? origin.missing.map((m) => `- ${m}`).join("\n") : "None."}`,
);
console.log("\n==========================================\n");

if (!post) {
  runRecord.end("report", `${report.proposals.length} proposals`);
  console.error("[retro] dry run — filed nothing. Re-run with --post to file the retro ticket.");
  process.exit(0);
}

let filed: Posted;
try {
  filed = postRetro({ origin, summary: report.summary, proposals: report.proposals }, gh);
} catch (err) {
  console.error(`[retro] PR #${rawPr.number}: filing failed — ${messageOf(err)}`);
  runRecord.fail(`filing failed: ${firstLineOf(err)}`);
  process.exit(1);
}
runRecord.end(
  "report",
  `filed ${filed.ticket.url} with ${filed.subIssues.length} sub-issues, ${filed.recurred.length} seen before`,
);
console.error(`[retro] filed ${filed.ticket.url}`);
for (const s of filed.subIssues) console.error(`  - ${s.url}`);
for (const s of filed.recurred) console.error(`  - ${s.url} (seen before: commented)`);
