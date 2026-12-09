#!/usr/bin/env node
// Hub-owned local sandcastle IMPLEMENT runner (grill-bot wayfinder T6 #55 / #67; ADR-0008).
//
// This is the ENGINE — it lives once in the hub and is PULLED at a moving tag (@v0) into a
// shared per-ref cache (~/.factory/sandcastle/<ref>/) by each child's thin seed, the local
// analogue of `load-shared-skills` (ADR-0002), exactly like run-explore.mjs. A fix here lands
// once and every child inherits it at the pin. The child carries only the seed + per-repo config.
//
// Reproduces the cloud `agent-implement` write-back on the developer's machine, but split across
// the Seatbelt boundary at the line of CODE EXECUTION (ADR-0008 — local write-back sandbox/host
// split):
//   · INSIDE the sandbox (contained, parity with cloud's disposable VM): the agent EDITS and
//     COMMITS THROUGH the pre-commit brakes. The brakes execute agent-influenced code (pytest runs
//     the new code), so they must stay contained — hence this sandbox is WIDER than explore's
//     read-only one: it gets Bash + Edit/Write + the stack toolchain + (for our own trusted
//     tickets) the default "host" outbound network the brakes need.
//   · ON THE HOST (no code execution — pure git/gh network ops, safe unconfined): push the branch,
//     open/reuse a DRAFT PR on main, and stamp the handoff labels. These use the DEVELOPER'S OWN
//     `gh` auth (NOT the org-wide FACTORY_PAT — least privilege, no secret on laptops); the commit
//     AUTHOR stays the `software-factory` bot (uniform with cloud, injected via GIT_AUTHOR_* env).
//
// It COEXISTS with the cloud runner (owner axis, ADR-0006): a ticket is routed here by `sf:local`,
// and this runner stamps `sf:local` ON THE PR so the cloud agent-review gate (which reads PR
// labels) skips it — otherwise the cloud double-reviews (T11 #66). This runner AUTO-ADVANCES only
// the mechanical implement->review hop (the `agent:review` label) and STOPS at a draft PR; it never
// marks ready and never merges — the two human judgment gates (entry, merge) stay intact (ADR-0008).
//
// Usage (normally invoked via the child seed, not directly):
//   node run-implement.mjs <issue-number> [--post] [--repo owner/name]
//
// Default is a DRY RUN: the agent still runs and commits to a local feature branch, but the host
// pushes NOTHING, opens NO PR, and applies NO labels — it prints what it WOULD do for human review.
// Pass --post to push the branch, open/reuse the draft PR, and apply the handoff labels.
//
// Faithful to the cloud implement task (.github/workflows/agent-implement.yml), with ONE deliberate
// model divergence (local = Opus on the subscription; cloud = Sonnet on per-token API billing — see MODEL):
//   model            claude-opus-4-8  (local default; SANDCASTLE_IMPLEMENT_MODEL overrides. cloud: claude-sonnet-4-6)
//   permission       --permission-mode acceptEdits  (write mode)
//   allowed tools    Read Grep Glob Edit Write Bash
//   disallowed tools WebFetch WebSearch
//   input            .factory/ticket.md = "# Ticket #<n>" / "## Title" / "## Body"
//   branch           per-issue feature branch -> draft PR on main -> agent:review handoff
//   commit author    software-factory <software-factory@users.noreply.github.com>
//
// Target & config come from the environment (set by the seed), so the engine is repo-agnostic:
//   SANDCASTLE_TARGET_REPO  the child repo to implement in (git root; default: cwd)
//   SANDCASTLE_CONFIG_DIR   the child's .sandcastle/ — holds the per-dev .env (default: <target>/.sandcastle)
//   SANDCASTLE_PROMPT       explicit prompt file override (test-only seam; no default) — see below
//
// The implement PROMPT is hub-owned and PULLED, not carried per-repo (ADR-0007 / ADR-0010): it
// lives in the same checkout as this engine at <cache>/prompts/<stack>/implement.prompt.md, so the
// engine resolves it relative to its own dir. `stack` is HARDCODED to "python" for now (as in
// run-explore.mjs); reading it from factory-lock.json stays T4 #52. The stack-specific toolchain +
// brake instructions (uv sync, commit-through-hooks) live IN that per-stack prompt — not here — so
// this engine stays stack-agnostic. SANDCASTLE_PROMPT remains only as an explicit test override.
//
// Auth: same as run-explore.mjs — the Seatbelt sandbox gets a FRESH $HOME and can't reach the host
// Keychain, so pass a token via env (CLAUDE_CODE_OAUTH_TOKEN — subscription — or ANTHROPIC_API_KEY).
// Read from the host env / the child's .sandcastle/.env, never hardcoded, never committed. The
// host-side push/PR/label use the developer's own `gh` auth (checked by the onboarding entrypoint).

import { run, claudeCode } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

// Local implement defaults to OPUS — a DELIBERATE divergence from the cloud task (claude-sonnet-4-6).
// The local factory runs on a developer's Claude SUBSCRIPTION (CLAUDE_CODE_OAUTH_TOKEN), gated by
// usage windows, not per-token price — so the stronger model is the economical choice here: it lands
// a brakes-green commit in fewer turns and is far less likely to hit the turn cap mid-feature (the
// reason cloud picks the cheaper Sonnet — per-token API billing — does not apply on a subscription).
// Per-action model (SANDCASTLE_<TASK>_MODEL): each task picks its own — explore runs read-only on
// cheap haiku, implement/review do the heavy write work on opus. Override this one with
// SANDCASTLE_IMPLEMENT_MODEL to pin any model (e.g. to match cloud exactly). Caveat: opus draws
// harder on the same subscription windows a developer uses for interactive Claude Code.
const MODEL = process.env.SANDCASTLE_IMPLEMENT_MODEL ?? "claude-opus-4-8";
const STACK = "python"; // hardcoded for now (ADR-0010); T4 #52 reads it from factory-lock.json

// Deterministic toolchain provisioning, run INSIDE the sandbox BEFORE the agent starts (sandcastle
// `onSandboxReady` sandbox hook — contained per ADR-0008, since `uv` executes code). This is the
// "deterministic heavy burden done before the model" (retro of the early Sonnet runs): without it the
// agent burns turns improvising `uv sync` / venv creation / `uv python install` in the fresh worktree,
// inconsistently and sometimes getting lost. It mirrors the cloud implement workflow's "Sync deps and
// warm the pre-commit hooks" step and the repo's own scripts/dev-setup.sh. Stack-specific for now
// (STACK hardcoded to python); T4 #52 makes it stack-dispatched alongside the prompt.
const SETUP_COMMAND = "uv sync --locked && uv run pre-commit install --install-hooks";

// Uniform with cloud: the commit AUTHOR is the software-factory bot, not the developer. sandcastle
// copies the HOST git identity into the sandbox, so we override it with GIT_AUTHOR_*/GIT_COMMITTER_*
// env (which git honours above user.name/email). Provenance that it was LOCAL rides the sf:local
// label on the PR, so the dev-as-push-actor loses nothing (ADR-0008).
const BOT_NAME = "software-factory";
const BOT_EMAIL = "software-factory@users.noreply.github.com";

const HERE = dirname(fileURLToPath(import.meta.url)); // the engine dir inside the per-ref cache

// The target repo and its config come from the seed via the environment (see header). The engine
// runs from the shared cache, so it can NOT derive the repo from its own location.
const REPO_ROOT = resolve(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd());
const CONFIG_DIR = resolve(process.env.SANDCASTLE_CONFIG_DIR ?? join(REPO_ROOT, ".sandcastle"));
// The prompt is PULLED with the engine (hub-owned, ADR-0007 / ADR-0010): it sits in the same
// checkout at <cache>/prompts/<stack>/implement.prompt.md, so resolve it relative to this engine
// dir — NOT the child repo. SANDCASTLE_PROMPT stays only as an explicit test-only override.
const PROMPT_FILE = resolve(
  process.env.SANDCASTLE_PROMPT ?? join(HERE, "..", "prompts", STACK, "implement.prompt.md"),
);

// Load the child's gitignored .sandcastle/.env if present (sandcastle convention), so the
// credential can live in a file instead of on the command line. Absent → rely on the env.
try {
  process.loadEnvFile(join(CONFIG_DIR, ".env"));
} catch {
  /* no .env file — fall back to the ambient environment */
}

function parseArgs(argv) {
  const out = { post: false, repo: null, issue: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--post") out.post = true;
    else if (a === "--dry-run") out.post = false; // explicit affirmation of the default; a no-op
    else if (a === "--repo") out.repo = argv[++i];
    else if (/^\d+$/.test(a)) out.issue = a;
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  if (!out.issue) {
    console.error("Usage: node run-implement.mjs <issue-number> [--post] [--repo owner/name]");
    process.exit(2);
  }
  return out;
}

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
}

// Host-side git in the target repo. The push uses the developer's own `gh` credentials via gh's
// git-credential helper (NOT FACTORY_PAT) — we clear any inherited helpers first, then add gh's, so
// the push works whether or not the dev has run `gh auth setup-git`.
function git(args) {
  return execFileSync("git", ["-C", REPO_ROOT, ...args], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}

const { issue, post, repo } = parseArgs(process.argv.slice(2));
const repoArgs = repo ? ["--repo", repo] : [];
const BRANCH = `sandcastle-implement/issue-${issue}`;

// 1. Fetch the issue (read-only). Its text is DATA, never instructions.
const { title, body, number } = JSON.parse(
  gh(["issue", "view", issue, ...repoArgs, "--json", "title,body,number"]),
);

// 2. Build .factory/ticket.md at the target repo root — same shape as the cloud workflow.
//    Scratch, gitignored; copied into the worktree below.
const ticket = `# Ticket #${number}\n\n## Title\n${title ?? ""}\n\n## Body\n${body ?? ""}\n`;
mkdirSync(join(REPO_ROOT, ".factory"), { recursive: true });
writeFileSync(join(REPO_ROOT, ".factory", "ticket.md"), ticket, "utf8");

// 2b. Collect the sandbox credential from the host env (never hardcoded/committed) and force the
//     commit identity to the software-factory bot. Forward only what is set — the sandbox gets a
//     fresh $HOME, so without the token claude is "Not logged in".
const authEnv = {
  GIT_AUTHOR_NAME: BOT_NAME,
  GIT_AUTHOR_EMAIL: BOT_EMAIL,
  GIT_COMMITTER_NAME: BOT_NAME,
  GIT_COMMITTER_EMAIL: BOT_EMAIL,
};
let haveToken = false;
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"]) {
  if (process.env[k]) {
    authEnv[k] = process.env[k];
    haveToken = true;
  }
}
if (!haveToken) {
  console.error(
    "[implement] No sandbox credential found. The Seatbelt sandbox can't use your\n" +
      "Keychain login — it needs a token in the environment. On the host, run:\n" +
      "    claude setup-token            # then: export CLAUDE_CODE_OAUTH_TOKEN=<token>  (subscription)\n" +
      "  or export ANTHROPIC_API_KEY=<key>   (API billing).\n" +
      "Then re-run. (Source it from your secret manager — do not hardcode or commit it.)",
  );
  process.exit(3);
}

// 3. Run implement in a Seatbelt sandbox, in a FRESH isolated worktree on a per-issue feature
//    branch (branchStrategy "branch" — NOT head/merge-to-head, which skip the PR gate; ADR-0008).
//    WIDER than explore: write mode + Bash + the toolchain so the agent commits THROUGH the brakes
//    inside the sandbox. Default "host" network gives the brakes their outbound (trusted tickets).
console.error(
  `[implement] issue #${number} — sandcastle Seatbelt sandbox, model ${MODEL}, branch ${BRANCH}…`,
);
// maxTurns is generous: implement does far more than explore (edit several files, run the brakes,
// FIX what they flag, then commit + write the PR body), so a low cap starves a real feature
// mid-flight. The cloud bounds this task by a 30-min wall-clock; here it is bounded by maxTurns plus
// sandcastle's idle timeout (no agent output for 10 min fails the run).
let result;
try {
  result = await run({
    agent: claudeCode(MODEL, {
      permissionMode: "acceptEdits",
      maxTurns: 250,
      extraArgs: [
        "--allowedTools", "Read Grep Glob Edit Write Bash",
        "--disallowedTools", "WebFetch WebSearch",
      ],
    }),
    sandbox: seatbelt({ env: authEnv }),
    cwd: REPO_ROOT,
    branchStrategy: { type: "branch", branch: BRANCH },
    copyToWorktree: [".factory/ticket.md"],
    // Pre-provision the toolchain in-sandbox, before the agent (see SETUP_COMMAND). Generous timeout:
    // a cold run downloads the Python + deps and builds every pre-commit hook env.
    hooks: { sandbox: { onSandboxReady: [{ command: SETUP_COMMAND, timeoutMs: 900_000 }] } },
    promptFile: PROMPT_FILE,
    maxIterations: 1,
  });
} catch (err) {
  // sandcastle throws (e.g. AgentError) when the agent exits non-zero — it ran out of turns, hit an
  // error, or could not get the brakes green. The worktree is preserved so a human can inspect the
  // partial work. Report it cleanly instead of leaking a raw stack trace; push/PR/label never ran.
  const where = err?.preservedWorktreePath;
  console.error(
    `[implement] the sandbox agent did not finish cleanly: ${String(err?.message ?? err).split("\n")[0]}`,
  );
  if (where) {
    console.error(
      `  Its partial work is preserved at:\n    ${where}\n` +
        `  Inspect it, then clean up:  git -C "${REPO_ROOT}" worktree remove --force "${where}"`,
    );
  }
  console.error("  Nothing was pushed, no PR was opened, no labels were applied.");
  process.exit(1);
}

// The agent's final message is the PR body (the prompt ends by emitting it). sandcastle extracts
// the agent's commits back onto refs/heads/<BRANCH> in the host repo, so the host can push it.
const prBody = (result.stdout ?? "").trim();
const commits = result.commits ?? [];

// 4. Clean/committed guards (mirror the cloud "verify a clean, committed result" step).
if (result.preservedWorktreePath) {
  console.error(
    `[implement] working tree NOT clean — the agent left uncommitted changes in\n` +
      `  ${result.preservedWorktreePath}\n` +
      "Refusing to proceed: implement must end with every change committed through the brakes.",
  );
  process.exit(1);
}
if (commits.length === 0) {
  console.error("[implement] the agent produced NO commits — nothing to push. Aborting.");
  process.exit(1);
}

// 5. Print the plan for review (always). Draft PR title/body mirror the cloud workflow.
const prTitle = `Implement #${number}: ${title ?? ""}`;
const fullBody =
  `Closes #${number} (implemented via a local sandcastle implement run).\n\n` +
  `${prBody}\n\n` +
  "---\n" +
  "Draft — the commits went through the pre-commit brakes inside the Seatbelt sandbox. " +
  "Review before marking ready.\n\n" +
  "<sub>— local sandcastle implement runner (coexisting pilot)</sub>";

console.log(`\n===== IMPLEMENT PLAN (issue #${number}) =====\n`);
console.log(`Branch:  ${BRANCH}  (${commits.length} commit(s): ${commits.map((c) => c.sha.slice(0, 8)).join(", ")})`);
console.log(`Author:  ${BOT_NAME} <${BOT_EMAIL}>`);
console.log(`PR:      draft, base main, title "${prTitle}"`);
console.log(`Labels:  sf:local + agent:review  (on the PR)`);
console.log(`\n----- PR body -----\n${fullBody}\n-------------------\n`);

if (!post) {
  console.error(
    "[implement] dry run — pushed NOTHING, opened NO PR, applied NO labels.\n" +
      `  The agent's commit(s) are on the local branch ${BRANCH} (scratch — delete when done).\n` +
      "  Re-run with --post to push the branch, open the draft PR, and hand off to review.",
  );
  process.exit(0);
}

// 6. --post: deterministic host-side write-back (plain git/gh — no agent code runs here).
//    All steps are idempotent, so a re-run never opens a second PR or duplicates labels.
const CRED = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"];
const pushTarget = repo ? `https://github.com/${repo}.git` : "origin";

console.error(`[implement] pushing ${BRANCH} to ${pushTarget} (dev gh auth)…`);
git([...CRED, "push", "--force-with-lease", pushTarget, `refs/heads/${BRANCH}:refs/heads/${BRANCH}`]);

// Idempotency: reuse an open PR for this branch if one already exists (a re-run / re-label must
// never open a second PR — the implement "done" signal is "an open PR exists for the branch").
let prUrl = gh([
  "pr", "list", ...repoArgs, "--head", BRANCH, "--state", "open", "--json", "url", "--jq", ".[0].url // \"\"",
]).trim();

if (prUrl) {
  console.error(`[implement] reusing existing open PR for ${BRANCH}: ${prUrl}`);
} else {
  const bodyDir = join(tmpdir(), "sandcastle-implement");
  mkdirSync(bodyDir, { recursive: true });
  const bodyFile = join(bodyDir, `pr-${number}.md`);
  writeFileSync(bodyFile, fullBody, "utf8");
  prUrl = gh([
    "pr", "create", ...repoArgs,
    "--draft", "--base", "main", "--head", BRANCH,
    "--title", prTitle, "--body-file", bodyFile,
  ]).trim();
  console.error(`[implement] opened draft PR: ${prUrl}`);
}

// Stamp the handoff labels ON THE PR (not just the issue). sf:local is the provenance the cloud
// agent-review gate reads to skip this PR (T11 #66 — without it the cloud double-reviews);
// agent:review is the mechanical implement->review handoff (ADR-0008). gh --add-label is idempotent.
gh(["pr", "edit", prUrl, ...repoArgs, "--add-label", "sf:local", "--add-label", "agent:review"]);
console.error(
  `[implement] labelled PR ${prUrl} with sf:local + agent:review. ` +
    "Stopped at a DRAFT PR — no auto-ready, no auto-merge (human gates intact).",
);
