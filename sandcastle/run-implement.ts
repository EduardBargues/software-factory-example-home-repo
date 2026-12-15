#!/usr/bin/env node
// Hub-owned local sandcastle IMPLEMENT runner (grill-bot wayfinder T6 #55 / #67; ADR-0008).
//
// This is the ENGINE — it lives once in the hub and is PULLED at a moving tag (@v0) into a
// shared per-ref cache (~/.factory/sandcastle/<ref>/) by each child's thin seed, the local
// analogue of `load-shared-skills` (ADR-0002), exactly like run-explore.ts. A fix here lands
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
//   node run-implement.ts <issue-number> [--post] [--repo owner/name]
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
// run-explore.ts); reading it from factory-lock.json stays T4 #52. The stack-specific toolchain +
// brake instructions (uv sync, commit-through-hooks) live IN that per-stack prompt — not here — so
// this engine stays stack-agnostic. SANDCASTLE_PROMPT remains only as an explicit test override.
//
// Auth: same as run-explore.ts — the Seatbelt sandbox gets a FRESH $HOME and can't reach the host
// Keychain, so pass a token via env (CLAUDE_CODE_OAUTH_TOKEN — subscription — or ANTHROPIC_API_KEY).
// Read from the host env / the child's .sandcastle/.env, never hardcoded, never committed. The
// host-side push/PR/label use the developer's own `gh` auth (checked by the onboarding entrypoint).

import { run, claudeCode } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir, tmpdir } from "node:os";
import { messageOf, preservedWorktreeOf } from "./errors.ts";
import { gh } from "./gh.ts";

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

// maxTurns caps the agentic loop (one turn = one model step + its tool round); hitting it force-stops
// the agent mid-feature. Default is generous because implement does far more than explore (edit, run
// the brakes, FIX what they flag, commit, write the PR body). Overridable via SANDCASTLE_IMPLEMENT_MAX_TURNS
// so the factory-tuning loop can sweep the cap (40, 65, 90…) with no code edit.
const MAX_TURNS = Number(process.env.SANDCASTLE_IMPLEMENT_MAX_TURNS ?? 250);

// Deterministic toolchain provisioning, run INSIDE the sandbox BEFORE the agent (sandcastle
// `onSandboxReady` sandbox hook — contained per ADR-0008, since `uv` executes code). This is the
// "deterministic heavy burden done before the model" (retro of the early Sonnet runs): without it the
// agent burns turns improvising `uv sync` / venv creation / `uv python install` in the fresh worktree,
// inconsistently and sometimes getting lost.
//
// It is a BLOCKING pre-agent step: sandcastle runs it to completion and only then starts the agent, so
// by the agent's FIRST turn — long before its first `git commit` — `.venv` exists and every brake env is
// warm. If it fails (non-zero) the whole run ABORTS here, before the agent (fail-closed): we never reach
// a commit with a half-built venv. It mirrors the cloud implement workflow's "Sync deps and warm the
// pre-commit hooks" step and the repo's own scripts/dev-setup.sh. Stack-specific for now (STACK
// hardcoded to python); T4 #52 makes it stack-dispatched alongside the prompt.
//
// It also installs the BRAKE GATE as a real git pre-commit hook, so the agent commits THROUGH the brakes
// exactly as in cloud. The naive route — `pre-commit install` writing .git/hooks/pre-commit — is blocked:
// git worktrees share the common .git/hooks, which sandcastle force-protects READ-ONLY (an agent that
// could write there would have a host-code-execution escape). The fix is to NOT write .git/hooks at all,
// but point git at a hook in a WRITABLE, git-ignored dir via core.hooksPath (see GIT_CONFIG_* env below):
//   · `install-hooks` warms every brake's ENVIRONMENT in PRE_COMMIT_HOME (writes no git hook);
//   · we drop a one-line hook at .factory/hooks/pre-commit that execs `uv run pre-commit run` — the
//     worktree's own uv/.venv, which works in-sandbox (the repo's shared .git/hooks/pre-commit, if the dev
//     ran `pre-commit install` on their checkout, is pinned to the HOST python that seatbelt KILLS — it
//     "died of signal 6" in testing). Pointing core.hooksPath here BYPASSES that broken inherited hook
//     (core.hooksPath replaces the hooks dir wholesale) AND installs ours.
// This is deterministic provisioning of the exact workaround the agent otherwise reinvents by hand,
// burning turns — same brakes, same .pre-commit-config.yaml, same commit-through-the-hook as cloud.
// Warming the envs here, off the model's clock and into the persistent factory cache, keeps the hook fast.
const SETUP_COMMAND = [
  "uv sync --locked",
  "uv run pre-commit install-hooks",
  'HOOKS_DIR="$(git rev-parse --show-toplevel)/.factory/hooks"',
  'mkdir -p "$HOOKS_DIR"',
  `printf '%s\\n' '#!/usr/bin/env bash' 'exec uv run pre-commit run' > "$HOOKS_DIR/pre-commit"`,
  'chmod +x "$HOOKS_DIR/pre-commit"',
  // Point the sandbox's git at our hook. --global writes the FRESH sandbox $HOME/.gitconfig (writable,
  // sandbox-only — the host push/PR git is a separate process with a clean env), with an ABSOLUTE path so
  // it resolves from any cwd. This replaces the hooks dir for every `git commit` the agent makes, so our
  // brake hook runs and the broken inherited .git/hooks/pre-commit never does. (The commit AUTHOR identity
  // still comes from GIT_AUTHOR_*/GIT_COMMITTER_* env, which outrank config — untouched.)
  'git config --global core.hooksPath "$HOOKS_DIR"',
].join(" && ");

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

function parseArgs(argv: string[]): { post: boolean; repo: string | null; issue: string } {
  const out: { post: boolean; repo: string | null; issue: string | null } = {
    post: false,
    repo: null,
    issue: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--post") out.post = true;
    else if (a === "--dry-run")
      out.post = false; // explicit affirmation of the default; a no-op
    else if (a === "--repo") out.repo = argv[++i] ?? null;
    else if (a !== undefined && /^\d+$/.test(a)) out.issue = a;
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  const issue = out.issue;
  if (!issue) {
    console.error("Usage: node run-implement.ts <issue-number> [--post] [--repo owner/name]");
    process.exit(2);
  }
  return { ...out, issue };
}

// Host-side git in the target repo. The push uses the developer's own `gh` credentials via gh's
// git-credential helper (NOT FACTORY_PAT) — we clear any inherited helpers first, then add gh's, so
// the push works whether or not the dev has run `gh auth setup-git`.
function git(args: string[]): string {
  return execFileSync("git", ["-C", REPO_ROOT, ...args], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}

// Non-throwing git: trimmed stdout on success, null on any non-zero exit (stderr suppressed). For
// probing state (does a ref exist?) where a miss is expected, not an error.
function gitTry(args: string[]): string | null {
  try {
    return execFileSync("git", ["-C", REPO_ROOT, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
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
const authEnv: Record<string, string> = {
  GIT_AUTHOR_NAME: BOT_NAME,
  GIT_AUTHOR_EMAIL: BOT_EMAIL,
  GIT_COMMITTER_NAME: BOT_NAME,
  GIT_COMMITTER_EMAIL: BOT_EMAIL,
};
let haveToken = false;
for (const k of ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"]) {
  const v = process.env[k];
  if (v) {
    authEnv[k] = v;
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

// uv's project discovery walks UP from the worktree (sandcastle places it at
// <repo>/.sandcastle/worktrees/<branch>/) and READS every ancestor pyproject.toml, looking for a
// [tool.uv.workspace] table. The nearest one is the target repo's own <repo>/pyproject.toml — which
// sits OUTSIDE the sandbox (ADR-0008 keeps the live working dir + the gitignored .env out of reach).
// Seatbelt allows metadata/stat everywhere but denies CONTENT reads outside the mounted roots, so the
// walk's open() of that file fails (EPERM) and aborts uv with exit 2 — breaking BOTH the setup hook
// below AND every commit-time `uv run` brake (mypy, pytest, import-linter, …). Grant a READ-ONLY view
// of just that one file: it is tracked and non-secret, byte-identical to the worktree's own copy, so
// nothing new crosses the boundary — it only lets the walk complete and see there is no workspace, so
// uv treats the worktree as the standalone project it is. (Verified: uv reads ONLY the ancestor
// pyproject.toml during the walk — not its .python-version/uv.lock, which it takes from the project.)
const ROOT_PYPROJECT = join(REPO_ROOT, "pyproject.toml");
// seatbelt mounts appear in-place (sandboxPath must equal hostPath), so pass both.
const uvWalkMounts = existsSync(ROOT_PYPROJECT)
  ? [{ hostPath: ROOT_PYPROJECT, sandboxPath: ROOT_PYPROJECT, readonly: true }]
  : [];

// Persistent, factory-owned toolchain caches, mounted read-WRITE at STABLE paths under ~/.factory so the
// pre-commit brake ENVIRONMENTS survive across runs — this is what makes the provisioning (above) and the
// commit-time brake hook fast instead of a 6-15 min cold rebuild every run. The sandbox gets a FRESH $HOME
// each run, so without stable caches every run re-downloads Python, re-syncs deps, and REBUILDS all brake
// envs. The subtle trap we hit: a pre-commit Python hook env is pinned to the ABSOLUTE PATH of the Python
// that built it; left in the ephemeral $HOME that path changes each run, the env reads "unhealthy", and
// pre-commit rebuilds it — defeating the cache. Pinning uv's Python install dir to a stable factory path
// keeps those envs valid, so `install-hooks` and the commit hook reuse them warm. These caches are consumed ONLY
// by future sandboxes (never the host, never the dev's own ~/.cache) — a poisoned cache can only affect
// later factory runs, which stays inside ADR-0008's containment. PIP_INDEX_URL pins public PyPI: pre-commit
// builds its Python hook envs with pip, and a corporate host pip config can point at a token-gated index
// (401 in the sandbox, which carries no token) — this mirrors grill-bot's own uv.lock PyPI override.
const FACTORY = join(homedir(), ".factory");
const UV_PYTHON_DIR = join(FACTORY, "sandcastle-uv-python");
const UV_CACHE_DIR = join(FACTORY, "sandcastle-uv-cache");
const PRE_COMMIT_HOME = join(FACTORY, "sandcastle-precommit");
// A writable temp dir for the sandbox shell. Seatbelt denies /tmp, so zsh cannot create its heredoc
// temp file (TMPPREFIX defaults to /tmp/zsh*) and ANY `<<EOF` dies with "operation not permitted" —
// which makes the agent's natural multi-line `git commit -m "$(cat <<'EOF' … )"` fail. Point TMPDIR and
// zsh's TMPPREFIX at a mounted, writable factory dir so heredocs (and any temp-file command) just work.
const SANDBOX_TMP = join(FACTORY, "sandcastle-tmp");
for (const d of [UV_PYTHON_DIR, UV_CACHE_DIR, PRE_COMMIT_HOME, SANDBOX_TMP])
  mkdirSync(d, { recursive: true });
Object.assign(authEnv, {
  UV_PYTHON_INSTALL_DIR: UV_PYTHON_DIR,
  UV_CACHE_DIR,
  PRE_COMMIT_HOME,
  PIP_INDEX_URL: "https://pypi.org/simple",
  TMPDIR: SANDBOX_TMP,
  TMPPREFIX: join(SANDBOX_TMP, "zsh"),
});
// Identity mounts (seatbelt requires sandboxPath === hostPath); read-write so the caches populate.
const mounts = [
  ...uvWalkMounts,
  { hostPath: UV_PYTHON_DIR, sandboxPath: UV_PYTHON_DIR, readonly: false },
  { hostPath: UV_CACHE_DIR, sandboxPath: UV_CACHE_DIR, readonly: false },
  { hostPath: PRE_COMMIT_HOME, sandboxPath: PRE_COMMIT_HOME, readonly: false },
  { hostPath: SANDBOX_TMP, sandboxPath: SANDBOX_TMP, readonly: false },
];

// Guarantee a fresh base. sandcastle's branch strategy REUSES refs/heads/<BRANCH> when it already
// exists and silently IGNORES any base ref — so a leftover scratch branch from an earlier run for the
// same issue (a dry-run never pushed, or a crashed run) would pile this run onto stale commits, or
// no-op on already-"done" work, instead of re-implementing from HEAD. Delete the local scratch branch
// first. Scoped to the exact scratch name and local-only — it never touches the remote or a real
// branch. `worktree prune` clears admin entries for worktrees whose dirs are already gone, so a normal
// left-behind branch deletes cleanly; a branch still held by a LIVE worktree (a crashed run a human
// hasn't cleaned up) fails fast with guidance rather than silently reusing it.
git(["worktree", "prune"]);
if (gitTry(["rev-parse", "--verify", "--quiet", `refs/heads/${BRANCH}`]) !== null) {
  try {
    git(["branch", "-D", BRANCH]);
    console.error(`[implement] removed stale local scratch branch ${BRANCH} from a previous run.`);
  } catch {
    console.error(
      `[implement] scratch branch ${BRANCH} is checked out in a leftover worktree from an earlier ` +
        `run. Inspect and remove it, then re-run:\n` +
        `    git -C "${REPO_ROOT}" worktree list\n` +
        `    git -C "${REPO_ROOT}" worktree remove --force <path>`,
    );
    process.exit(1);
  }
}

// maxTurns is generous: implement does far more than explore (edit several files, run the brakes,
// FIX what they flag, then commit + write the PR body), so a low cap starves a real feature
// mid-flight. The cloud bounds this task by a 30-min wall-clock; here it is bounded by maxTurns plus
// sandcastle's idle timeout (no agent output for 10 min fails the run).
let result;
try {
  result = await run({
    agent: claudeCode(MODEL, {
      permissionMode: "acceptEdits",
      maxTurns: MAX_TURNS,
      extraArgs: [
        "--allowedTools",
        "Read Grep Glob Edit Write Bash",
        "--disallowedTools",
        "WebFetch WebSearch",
      ],
    }),
    sandbox: seatbelt({ env: authEnv, mounts }),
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
  const where = preservedWorktreeOf(err);
  console.error(
    `[implement] the sandbox agent did not finish cleanly: ${messageOf(err).split("\n")[0]}`,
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
console.log(
  `Branch:  ${BRANCH}  (${commits.length} commit(s): ${commits.map((c) => c.sha.slice(0, 8)).join(", ")})`,
);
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
git([
  ...CRED,
  "push",
  "--force-with-lease",
  pushTarget,
  `refs/heads/${BRANCH}:refs/heads/${BRANCH}`,
]);

// Idempotency: reuse an open PR for this branch if one already exists (a re-run / re-label must
// never open a second PR — the implement "done" signal is "an open PR exists for the branch").
let prUrl = gh([
  "pr",
  "list",
  ...repoArgs,
  "--head",
  BRANCH,
  "--state",
  "open",
  "--json",
  "url",
  "--jq",
  '.[0].url // ""',
]).trim();

if (prUrl) {
  console.error(`[implement] reusing existing open PR for ${BRANCH}: ${prUrl}`);
} else {
  const bodyDir = join(tmpdir(), "sandcastle-implement");
  mkdirSync(bodyDir, { recursive: true });
  const bodyFile = join(bodyDir, `pr-${number}.md`);
  writeFileSync(bodyFile, fullBody, "utf8");
  prUrl = gh(
    [
      "pr",
      "create",
      ...repoArgs,
      "--draft",
      "--base",
      "main",
      "--head",
      BRANCH,
      "--title",
      prTitle,
      "--body-file",
      bodyFile,
    ],
    { create: true },
  ).trim();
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
