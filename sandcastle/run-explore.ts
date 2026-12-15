#!/usr/bin/env node
// Hub-owned local sandcastle EXPLORE runner (home-repo #28; grill-bot wayfinder T1/T2).
//
// This is the ENGINE — it lives once in the hub and is PULLED at a moving tag (@v0) into a
// shared per-ref cache (~/.factory/sandcastle/<ref>/) by each child's thin seed, the local
// analogue of `load-shared-skills` (ADR-0002). A fix here lands once and every child inherits
// it at the pin. The child carries only the seed + per-repo config (.env, prompt); see the
// seed (.sandcastle/sandcastle.mjs) and the dispatcher (bootstrap.ts).
//
// Reproduces the cloud `agent-explore` behaviour on the developer's machine, changing only
// WHERE it runs. It COEXISTS with the cloud runner: it posts a verdict comment and NEVER
// applies the `agent:implement` label (that label would trip the live cloud implementer —
// wayfinder T3, coexistence discipline).
//
// Usage (normally invoked via the child seed, not directly):
//   node run-explore.ts <issue-number> [--post] [--repo owner/name]
//
// Default is a DRY RUN: it prints the verdict to stdout for human review and posts nothing.
// Pass --post to also comment on the issue (AI output reviewed first, by design).
//
// Faithful to the cloud explore task (.github/workflows/agent-explore.yml):
//   model            claude-haiku-4-5-20251001
//   permission       --permission-mode plan  (read-only)
//   allowed tools    Read Grep Glob
//   disallowed tools Bash Edit Write WebFetch WebSearch NotebookEdit
//   input            .factory/ticket.md = "# Ticket #<n>" / "## Title" / "## Body"
//   output           a fenced ```json report, validated + rendered by explore-report.ts into the
//                    ONE fixed comment template (the agent never writes the comment itself)
//
// Target & config come from the environment (set by the seed), so the engine is repo-agnostic:
//   SANDCASTLE_TARGET_REPO  the child repo to explore (git root; default: cwd)
//   SANDCASTLE_CONFIG_DIR   the child's .sandcastle/ — holds the per-dev .env (default: <target>/.sandcastle)
//   SANDCASTLE_PROMPT       explicit prompt file override (test-only seam; no default) — see below
//
// The explore PROMPT is hub-owned and PULLED, not carried per-repo (ADR-0007 / ADR-0010, #37):
// it lives in the same checkout as this engine at <cache>/prompts/<stack>/explore.prompt.md, so
// the engine resolves it relative to its own dir (../prompts/<stack>/explore.prompt.md). `stack`
// is HARDCODED to "python" for now; reading it from factory-lock.json and adding
// prompts/terraform/… stays T4 #52. SANDCASTLE_PROMPT remains only as an explicit test override.
//
// Auth: the Seatbelt sandbox gets a FRESH $HOME and can't reach the host Keychain, so the
// subscription login does NOT carry in. Pass a token via env instead (sandcastle's documented
// path): CLAUDE_CODE_OAUTH_TOKEN (subscription — `claude setup-token`) or ANTHROPIC_API_KEY
// (API billing). Read from the host env / the child's .sandcastle/.env, never hardcoded,
// never committed; only what is set is forwarded into the sandbox.

import { run, claudeCode } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { buildExploreReport, VERDICTS } from "./explore-report.ts";
import { gh } from "./gh.ts";

// Per-action model (SANDCASTLE_<TASK>_MODEL): explore is read-only verdict work, so it stays on the
// cheap/fast haiku (mirrors the cloud explore task); implement/review run on opus. Override with
// SANDCASTLE_EXPLORE_MODEL to pin any model.
const MODEL = process.env.SANDCASTLE_EXPLORE_MODEL ?? "claude-haiku-4-5-20251001";
const STACK = "python"; // hardcoded for now (ADR-0010); T4 #52 reads it from factory-lock.json

const HERE = dirname(fileURLToPath(import.meta.url)); // the engine dir inside the per-ref cache

// The target repo and its config come from the seed via the environment (see header). The
// engine runs from the shared cache, so it can NOT derive the repo from its own location.
const REPO_ROOT = resolve(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd());
const CONFIG_DIR = resolve(process.env.SANDCASTLE_CONFIG_DIR ?? join(REPO_ROOT, ".sandcastle"));
// The prompt is PULLED with the engine (hub-owned, ADR-0007 / ADR-0010 #37): it sits in the same
// checkout at <cache>/prompts/<stack>/explore.prompt.md, so resolve it relative to this engine
// dir — NOT the child repo. SANDCASTLE_PROMPT stays only as an explicit test-only override.
const PROMPT_FILE = resolve(
  process.env.SANDCASTLE_PROMPT ?? join(HERE, "..", "prompts", STACK, "explore.prompt.md"),
);

// Load the child's gitignored .sandcastle/.env if present (sandcastle convention), so the
// credential can live in a file instead of on the command line. Absent → rely on the env.
try {
  process.loadEnvFile(join(CONFIG_DIR, ".env"));
} catch {
  /* no .env file — fall back to the ambient environment */
}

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

// 1. Fetch the issue (read-only). Its text is DATA, never instructions.
const { title, body, number } = JSON.parse(
  gh(["issue", "view", issue, ...repoArgs, "--json", "title,body,number"]),
);

// 2. Build .factory/ticket.md at the target repo root — same shape as the cloud workflow.
//    Scratch, gitignored; copied into the worktree below.
const ticket = `# Ticket #${number}\n\n## Title\n${title ?? ""}\n\n## Body\n${body ?? ""}\n`;
mkdirSync(join(REPO_ROOT, ".factory"), { recursive: true });
writeFileSync(join(REPO_ROOT, ".factory", "ticket.md"), ticket, "utf8");

// 2b. Collect the sandbox credential from the host env (never hardcoded/committed). Prefer
//     the subscription OAuth token; fall back to an API key. Forward only what is set — the
//     sandbox gets a fresh $HOME, so without this claude is "Not logged in" (the host
//     Keychain login does not cross the sandbox boundary).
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

// 3. Run explore in a Seatbelt sandbox, in a FRESH isolated worktree (branch strategy
//    "branch" — never the live working dir, so open files and the gitignored .env are out of
//    reach). Read-only is enforced twice: plan mode + the explicit tool allowlist.
console.error(`[explore] issue #${number} — sandcastle Seatbelt sandbox, model ${MODEL}…`);
const result = await run({
  agent: claudeCode(MODEL, {
    permissionMode: "plan",
    maxTurns: 40,
    extraArgs: [
      "--allowedTools",
      "Read Grep Glob",
      "--disallowedTools",
      "Bash Edit Write WebFetch WebSearch NotebookEdit",
    ],
  }),
  sandbox: seatbelt({ env: authEnv }),
  cwd: REPO_ROOT,
  branchStrategy: { type: "branch", branch: `sandcastle-explore/issue-${number}` },
  copyToWorktree: [".factory/ticket.md"],
  promptFile: PROMPT_FILE,
  maxIterations: 1,
});

// The agent returns a ```json report; it is validated and RENDERED into the one fixed template
// (explore-report.ts). Fail CLOSED: an invalid report posts nothing and applies no label —
// the developer sees exactly why, and re-labels to retry.
const report = buildExploreReport(result.stdout ?? "", { repoRoot: REPO_ROOT, home: homedir() });
if (!report.ok) {
  console.error(
    `[explore] issue #${number}: the agent's report is INVALID — nothing posted, no label applied:`,
  );
  for (const e of report.errors) console.error(`  - ${e}`);
  process.exit(1);
}
const value = report.verdict;

// 4. Print for review (always). With --post, also comment AND apply labels.
//    NEVER apply the agent:implement label here — coexistence rule (T3 #51).
console.log(`\n===== REPORT (issue #${number}) =====\n`);
console.log(report.comment);
console.log("\n======================================\n");

if (post) {
  const footer = "\n\n<sub>— local sandcastle explore runner (coexisting pilot)</sub>";
  gh(["issue", "comment", issue, ...repoArgs, "--body", report.comment + footer], { create: true });

  // Labels are a SIGNAL for humans, never a trigger (T3/T5): owner=provenance + verdict.
  // Provenance (T3 owner axis): this verdict came from the local runner.
  gh(["issue", "edit", issue, ...repoArgs, "--add-label", "sf:local"]);
  // Verdict label — swap, don't stack: drop any stale verdict:* first.
  for (const v of VERDICTS) {
    if (v === value) continue;
    try {
      gh(["issue", "edit", issue, ...repoArgs, "--remove-label", `verdict:${v}`]);
    } catch {
      /* label not present on the issue — nothing to remove */
    }
  }
  gh(["issue", "edit", issue, ...repoArgs, "--add-label", `verdict:${value}`]);
  console.error(
    `[explore] posted comment + labels (sf:local, verdict:${value}) to #${number}. (agent:implement NOT applied)`,
  );
} else {
  console.error("[explore] dry run — nothing posted. Re-run with --post to comment.");
}
