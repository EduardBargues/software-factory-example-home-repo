#!/usr/bin/env node
// Hub-owned local sandcastle REVIEW runner (grill-bot wayfinder T6 #55 / #68; ADR-0008).
//
// This is the ENGINE — it lives once in the hub and is PULLED at a moving tag (@v0) into a
// shared per-ref cache (~/.factory/sandcastle/<ref>/) by each child's thin seed, the local
// analogue of `load-shared-skills` (ADR-0002), exactly like run-explore.ts / run-implement.ts.
// A fix here lands once and every child inherits it at the pin. The child carries only the seed
// + per-repo config.
//
// Reproduces the cloud `agent-review` write-back on the developer's machine, split across the
// Seatbelt boundary at the line of CODE EXECUTION (ADR-0008 — local write-back sandbox/host split),
// exactly like run-implement.ts:
//   · INSIDE the sandbox (contained, parity with cloud's disposable VM): the agent REVIEWS the diff
//     and COMMITS its fixes THROUGH the pre-commit brakes. The brakes execute agent-influenced code
//     (pytest runs the fixed code), so they stay contained — hence this sandbox is WIDER than
//     explore's read-only one: Bash + Edit/Write + the stack toolchain + (for our own trusted PRs)
//     the default "host" outbound the brakes need. The review INPUTS (the diff + the originating
//     spec) are staged as FILES into the worktree, so reading them needs no sandbox network.
//   · ON THE HOST (no code execution — pure git/gh network ops, safe unconfined): push any fixes to
//     the PR head branch, post the review comment, and mark the draft PR ready. These use the
//     DEVELOPER'S OWN `gh` auth (NOT the org-wide FACTORY_PAT); the fix commit AUTHOR stays the
//     `software-factory` bot (uniform with cloud, injected via GIT_AUTHOR_* env).
//
// Unlike implement (which forces a FRESH per-issue branch off main), review acts on an EXISTING PR:
// it checks out the PR's HEAD ref into an isolated worktree, so the agent's fixes land on that same
// branch. It COEXISTS with the cloud runner: a PR carrying `sf:local` is skipped by the cloud
// agent-review gate (T11 #66), so only this runner reviews it. Review AUTO-ADVANCES draft->ready
// (the human-review handoff) but NEVER merges — the merge judgment gate stays with a human (ADR-0008).
//
// Usage (normally invoked via the child seed, not directly):
//   node run-review.ts <pr-number> [--post] [--repo owner/name]
//
// Default is a DRY RUN: the agent still runs and commits fixes to the local PR-head branch, but the
// host pushes NOTHING, posts NO comment, and does NOT mark the PR ready — it prints what it WOULD do
// for human review. Pass --post to push fixes, post the review, and mark the PR ready.
//
// Faithful to the cloud review task (.github/workflows/agent-review.yml), with ONE deliberate model
// divergence (local = Opus on the subscription; cloud = Sonnet on per-token API billing — see MODEL):
//   model            claude-opus-4-8  (local default; SANDCASTLE_REVIEW_MODEL overrides. cloud: claude-sonnet-4-6)
//   permission       --permission-mode acceptEdits  (write mode — fixes commit through the brakes)
//   allowed tools    Read Grep Glob Edit Write Bash
//   disallowed tools WebFetch WebSearch
//   inputs           .factory/diff.patch (PR diff vs main) + .factory/spec.md (linked issue/spec)
//   branch           the PR's own HEAD ref -> push fixes if any -> comment -> draft-to-ready
//   commit author    software-factory <software-factory@users.noreply.github.com>
//
// Target & config come from the environment (set by the seed), so the engine is repo-agnostic:
//   SANDCASTLE_TARGET_REPO  the child repo the PR lives in (git root; default: cwd)
//   SANDCASTLE_CONFIG_DIR   the child's .sandcastle/ — holds the per-dev .env (default: <target>/.sandcastle)
//   SANDCASTLE_PROMPT       explicit prompt file override (test-only seam; no default) — see below
//
// The review PROMPT is hub-owned and PULLED, not carried per-repo (ADR-0007 / ADR-0010): it lives
// in the same checkout as this engine at <cache>/prompts/<stack>/review.prompt.md, so the engine
// resolves it relative to its own dir. `stack` is HARDCODED to "python" for now (as in the sibling
// runners); reading it from factory-lock.json stays T4 #52. SANDCASTLE_PROMPT stays a test override.
//
// Auth: same as the sibling runners — the Seatbelt sandbox gets a FRESH $HOME and can't reach the
// host Keychain, so pass a token via env (CLAUDE_CODE_OAUTH_TOKEN — subscription — or ANTHROPIC_API_KEY).
// Read from the host env / the child's .sandcastle/.env, never hardcoded, never committed. The
// host-side push/comment/ready use the developer's own `gh` auth (checked by the onboarding entrypoint).

import { run, claudeCode } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir, tmpdir } from "node:os";
import { messageOf, preservedWorktreeOf } from "./errors.ts";
import { gh } from "./gh.ts";
import { buildReviewReport } from "./review-report.ts";

// Local review defaults to OPUS — a DELIBERATE divergence from the cloud task (claude-sonnet-4-6),
// for the same reason as implement: the local factory runs on a developer's Claude SUBSCRIPTION
// (gated by usage windows, not per-token price), so the stronger model is the economical choice —
// it reviews and lands brakes-green fixes in fewer turns. Per-action model (SANDCASTLE_<TASK>_MODEL):
// explore runs read-only on cheap haiku, implement/review do the heavy write work on opus. Override
// with SANDCASTLE_REVIEW_MODEL to pin any model (e.g. to match cloud exactly).
const MODEL = process.env.SANDCASTLE_REVIEW_MODEL ?? "claude-opus-4-8";
const STACK = "python"; // hardcoded for now (ADR-0010); T4 #52 reads it from factory-lock.json

// maxTurns caps the agentic loop; hitting it force-stops the agent mid-review. Default is generous
// because review reads the diff + spec, fixes what it safely can, and commits THROUGH the brakes
// (fixing what they flag). Overridable via SANDCASTLE_REVIEW_MAX_TURNS for the factory-tuning loop.
const MAX_TURNS = Number(process.env.SANDCASTLE_REVIEW_MAX_TURNS ?? 250);

// Deterministic toolchain provisioning + brake-hook install, run INSIDE the sandbox BEFORE the agent
// (sandcastle `onSandboxReady` hook — contained per ADR-0008). IDENTICAL to run-implement.ts: review
// commits fixes through the exact same pre-commit brakes, so it needs the exact same warm venv + the
// core.hooksPath hook that replaces the unusable inherited .git/hooks/pre-commit (host-Python, which
// seatbelt kills — "died of signal 6"). See run-implement.ts for the full rationale; keep the two in
// sync (T4 #52 will lift this shared setup into one stack-dispatched place).
const SETUP_COMMAND = [
  "uv sync --locked",
  "uv run pre-commit install-hooks",
  'HOOKS_DIR="$(git rev-parse --show-toplevel)/.factory/hooks"',
  'mkdir -p "$HOOKS_DIR"',
  `printf '%s\\n' '#!/usr/bin/env bash' 'exec uv run pre-commit run' > "$HOOKS_DIR/pre-commit"`,
  'chmod +x "$HOOKS_DIR/pre-commit"',
  'git config --global core.hooksPath "$HOOKS_DIR"',
].join(" && ");

// Uniform with cloud: fix commits are authored by the software-factory bot, not the developer.
// sandcastle copies the HOST git identity into the sandbox, so override it with GIT_AUTHOR_*/
// GIT_COMMITTER_* env (which git honours above user.name/email). Provenance that it was LOCAL rides
// the sf:local label already on the PR (ADR-0008).
const BOT_NAME = "software-factory";
const BOT_EMAIL = "software-factory@users.noreply.github.com";

const HERE = dirname(fileURLToPath(import.meta.url)); // the engine dir inside the per-ref cache

// The target repo and its config come from the seed via the environment (see header). The engine
// runs from the shared cache, so it can NOT derive the repo from its own location.
const REPO_ROOT = resolve(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd());
const CONFIG_DIR = resolve(process.env.SANDCASTLE_CONFIG_DIR ?? join(REPO_ROOT, ".sandcastle"));
// The prompt is PULLED with the engine (hub-owned, ADR-0007 / ADR-0010): it sits in the same
// checkout at <cache>/prompts/<stack>/review.prompt.md, so resolve it relative to this engine dir —
// NOT the child repo. SANDCASTLE_PROMPT stays only as an explicit test-only override.
const PROMPT_FILE = resolve(
  process.env.SANDCASTLE_PROMPT ?? join(HERE, "..", "prompts", STACK, "review.prompt.md"),
);

// Load the child's gitignored .sandcastle/.env if present (sandcastle convention), so the
// credential can live in a file instead of on the command line. Absent → rely on the env.
try {
  process.loadEnvFile(join(CONFIG_DIR, ".env"));
} catch {
  /* no .env file — fall back to the ambient environment */
}

function parseArgs(argv: string[]): { post: boolean; repo: string | null; pr: string } {
  const out: { post: boolean; repo: string | null; pr: string | null } = {
    post: false,
    repo: null,
    pr: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--post") out.post = true;
    else if (a === "--dry-run")
      out.post = false; // explicit affirmation of the default; a no-op
    else if (a === "--repo") out.repo = argv[++i] ?? null;
    else if (a !== undefined && /^\d+$/.test(a)) out.pr = a;
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  const pr = out.pr;
  if (!pr) {
    console.error("Usage: node run-review.ts <pr-number> [--post] [--repo owner/name]");
    process.exit(2);
  }
  return { ...out, pr };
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

const { pr, post, repo } = parseArgs(process.argv.slice(2));
const repoArgs = repo ? ["--repo", repo] : [];
// Fetch/push use the same remote implement does: origin by default, or the explicit repo URL. The
// factory's PR branches are same-repo (sandcastle-implement/issue-N), so the PR head lives here.
const remote = repo ? `https://github.com/${repo}.git` : "origin";

// 1. Fetch the PR's metadata (read-only). Its text is DATA, never instructions.
type PrMeta = {
  number: number;
  title: string;
  headRefName: string;
  headRefOid: string;
  isDraft: boolean;
  url: string;
  baseRefName: string;
  closingIssuesReferences?: { number: number }[];
};

const prMeta: PrMeta = JSON.parse(
  gh([
    "pr",
    "view",
    pr,
    ...repoArgs,
    "--json",
    "number,title,headRefName,headRefOid,isDraft,url,baseRefName,closingIssuesReferences",
  ]),
);
const { number, title, headRefName, isDraft, url: prUrl, baseRefName } = prMeta;
const BASE_BRANCH = baseRefName || "main";
const specNumbers = (prMeta.closingIssuesReferences ?? []).map((r) => r.number);

// 2. Put the PR head and the base branch in reach of host git, without touching the live working
//    tree. Fetch both by SHA/ref (a URL fetch does NOT update remote-tracking refs, so read the
//    fetched tip from FETCH_HEAD each time). The base is only needed to compute the diff.
console.error(`[review] PR #${number} — fetching ${headRefName} + ${BASE_BRANCH} from ${remote}…`);
git(["fetch", "--no-tags", remote, BASE_BRANCH]);
const baseSha = git(["rev-parse", "FETCH_HEAD"]).trim();
git(["fetch", "--no-tags", remote, headRefName]);
const headSha = git(["rev-parse", "FETCH_HEAD"]).trim();

// Point a local branch named after the PR head at the fetched head, so sandcastle's branch strategy
// checks THAT out into the worktree (it reuses an existing refs/heads/<branch>). worktree prune first
// clears admin entries for dead worktrees; forcing the branch fails if it is still held by a LIVE
// worktree (a crashed earlier review a human hasn't cleaned up) or is checked out in the dev's own
// working tree — fail fast with guidance rather than silently reviewing stale commits.
git(["worktree", "prune"]);
try {
  git(["branch", "-f", headRefName, headSha]);
} catch {
  console.error(
    `[review] could not point local branch ${headRefName} at the PR head — it is checked out ` +
      `(your working tree, or a leftover worktree from an earlier run). Inspect and free it, then re-run:\n` +
      `    git -C "${REPO_ROOT}" worktree list\n` +
      `    git -C "${REPO_ROOT}" worktree remove --force <path>`,
  );
  process.exit(1);
}

// 3. Stage the review inputs as DATA files at the target repo root (scratch, gitignored; copied into
//    the worktree below), so the sandbox reads them without any network — mirrors the cloud workflow.
mkdirSync(join(REPO_ROOT, ".factory"), { recursive: true });

// 3a. The PR diff against the base (three-dot = merge-base diff, like cloud's `origin/main...HEAD`).
const diff = git(["diff", `${baseSha}...${headSha}`]);
writeFileSync(join(REPO_ROOT, ".factory", "diff.patch"), diff, "utf8");

// 3b. The originating spec (the Spec axis): each issue the PR closes, title + body. Untrusted text ->
//     a file, never the prompt. No linked issue -> an explicit "no spec" note so the agent says so.
let spec;
if (specNumbers.length === 0) {
  spec =
    "# Spec\n\n_No linked issue found. Judge the Spec axis from the diff and PR description as best you can._\n";
} else {
  spec = specNumbers
    .map((n: number) => {
      const { title: t, body } = JSON.parse(
        gh(["issue", "view", String(n), ...repoArgs, "--json", "title,body"]),
      );
      return `# Spec — issue #${n}\n\n## ${t ?? ""}\n\n${body ?? ""}\n`;
    })
    .join("\n");
}
writeFileSync(join(REPO_ROOT, ".factory", "spec.md"), spec, "utf8");

// 3c. Collect the sandbox credential from the host env (never hardcoded/committed) and force the fix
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
    "[review] No sandbox credential found. The Seatbelt sandbox can't use your\n" +
      "Keychain login — it needs a token in the environment. On the host, run:\n" +
      "    claude setup-token            # then: export CLAUDE_CODE_OAUTH_TOKEN=<token>  (subscription)\n" +
      "  or export ANTHROPIC_API_KEY=<key>   (API billing).\n" +
      "Then re-run. (Source it from your secret manager — do not hardcode or commit it.)",
  );
  process.exit(3);
}

// 4. Run review in a Seatbelt sandbox, in an isolated worktree on the PR's own HEAD branch, in write
//    mode so fixes commit THROUGH the brakes inside the sandbox. Same toolchain/cache/TMPDIR plumbing
//    as implement (see run-implement.ts for the full rationale behind each mount and env var).
console.error(
  `[review] PR #${number} — sandcastle Seatbelt sandbox, model ${MODEL}, branch ${headRefName}…`,
);

// uv's project discovery walks UP from the worktree and reads every ancestor pyproject.toml; the
// nearest is the target repo's own, which sits OUTSIDE the sandbox. Grant a READ-ONLY view of just
// that one tracked, non-secret file so the walk completes (identical to run-implement.ts).
const ROOT_PYPROJECT = join(REPO_ROOT, "pyproject.toml");
const uvWalkMounts = existsSync(ROOT_PYPROJECT)
  ? [{ hostPath: ROOT_PYPROJECT, sandboxPath: ROOT_PYPROJECT, readonly: true }]
  : [];

// Persistent, factory-owned toolchain caches at STABLE paths under ~/.factory so the brake
// environments survive across runs (a fresh sandbox $HOME each run would otherwise cold-rebuild
// them). Shared with implement — same factory, same warm caches. See run-implement.ts for the full
// rationale (the Python-env absolute-path trap, the PIP_INDEX_URL pin, the Seatbelt /tmp heredoc fix).
const FACTORY = join(homedir(), ".factory");
const UV_PYTHON_DIR = join(FACTORY, "sandcastle-uv-python");
const UV_CACHE_DIR = join(FACTORY, "sandcastle-uv-cache");
const PRE_COMMIT_HOME = join(FACTORY, "sandcastle-precommit");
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
const mounts = [
  ...uvWalkMounts,
  { hostPath: UV_PYTHON_DIR, sandboxPath: UV_PYTHON_DIR, readonly: false },
  { hostPath: UV_CACHE_DIR, sandboxPath: UV_CACHE_DIR, readonly: false },
  { hostPath: PRE_COMMIT_HOME, sandboxPath: PRE_COMMIT_HOME, readonly: false },
  { hostPath: SANDBOX_TMP, sandboxPath: SANDBOX_TMP, readonly: false },
];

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
    branchStrategy: { type: "branch", branch: headRefName },
    copyToWorktree: [".factory/diff.patch", ".factory/spec.md"],
    hooks: { sandbox: { onSandboxReady: [{ command: SETUP_COMMAND, timeoutMs: 900_000 }] } },
    promptFile: PROMPT_FILE,
    maxIterations: 1,
  });
} catch (err) {
  // sandcastle throws when the agent exits non-zero. The worktree is preserved for inspection;
  // nothing was pushed, no comment posted, the PR stays draft.
  const where = preservedWorktreeOf(err);
  console.error(
    `[review] the sandbox agent did not finish cleanly: ${messageOf(err).split("\n")[0]}`,
  );
  if (where) {
    console.error(
      `  Its partial work is preserved at:\n    ${where}\n` +
        `  Inspect it, then clean up:  git -C "${REPO_ROOT}" worktree remove --force "${where}"`,
    );
  }
  console.error("  Nothing was pushed, no comment posted, the PR was left as-is.");
  process.exit(1);
}

// The agent ends with a ```json review report (review-report.ts). sandcastle extracts any fix commits
// back onto refs/heads/<headRefName> in the host repo.
const commits = result.commits ?? [];

// 5. Clean-tree guard (mirror the cloud "Verify a clean tree" step): a review that edited but did not
//    commit must not be pushed/announced. A clean review with NO fixes is fine — that is the norm.
if (result.preservedWorktreePath) {
  console.error(
    `[review] working tree NOT clean — the agent left uncommitted changes in\n` +
      `  ${result.preservedWorktreePath}\n` +
      "Refusing to proceed: any fix must be committed through the brakes.",
  );
  process.exit(1);
}
// Fixes to push? Compare the post-run branch tip to the PR head we started from (the cloud
// HEAD != BASE_SHA guard). commits.length is the direct signal; cross-check the SHA.
const newHead = gitTry(["rev-parse", headRefName]);
const fixesMade = commits.length > 0 || (newHead !== null && newHead !== headSha);

// Validate the report — shape, consistency, AND against what we observed (fixesMade) — BEFORE any
// write. Fail closed: an invalid report pushes nothing, posts nothing, and leaves the PR draft.
const report = buildReviewReport(result.stdout ?? "", {
  repoRoot: REPO_ROOT,
  home: homedir(),
  fixesMade,
});
if (!report.ok) {
  console.error(
    `[review] PR #${number}: the agent's review report is INVALID — nothing pushed, no comment, PR left as-is:`,
  );
  for (const e of report.errors) console.error(`  - ${e}`);
  if (fixesMade)
    console.error(
      `  (its fix commit(s) stay on the LOCAL branch ${headRefName} only — not pushed.)`,
    );
  process.exit(1);
}

// 6. Print the plan for review (always). The PR comment body mirrors the cloud workflow.
const commentBody =
  "## Automated review (agent:review)\n\n" +
  `${report.body}\n\n` +
  "---\n" +
  (fixesMade
    ? "Fixes are committed on the branch and went through the pre-commit brakes inside the Seatbelt sandbox. "
    : "No fixes were needed. ") +
  "Marking ready for human review.\n\n" +
  "<sub>— local sandcastle review runner (coexisting pilot)</sub>";

console.log(`\n===== REVIEW PLAN (PR #${number}) =====\n`);
console.log(`PR:      ${prUrl}  "${title ?? ""}"`);
console.log(`Branch:  ${headRefName}`);
console.log(
  fixesMade
    ? `Fixes:   ${commits.length} commit(s): ${commits.map((c) => c.sha.slice(0, 8)).join(", ")}  (author ${BOT_NAME})`
    : "Fixes:   none — clean review",
);
console.log(
  `Action:  post review comment, then mark ${isDraft ? "draft→ready" : "ready (already ready)"}`,
);
console.log(`\n----- review comment -----\n${commentBody}\n--------------------------\n`);

if (!post) {
  console.error(
    "[review] dry run — pushed NOTHING, posted NO comment, left the PR as-is.\n" +
      (fixesMade
        ? `  The agent's fix commit(s) are on the local branch ${headRefName} (scratch — not pushed).\n`
        : "  The agent made no fixes.\n") +
      "  Re-run with --post to push fixes, post the review, and mark the PR ready.",
  );
  process.exit(0);
}

// 7. --post: deterministic host-side write-back (plain git/gh — no agent code runs here).
const CRED = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"];

if (fixesMade) {
  console.error(`[review] pushing review fixes to ${headRefName} on ${remote} (dev gh auth)…`);
  git([
    ...CRED,
    "push",
    "--force-with-lease",
    remote,
    `refs/heads/${headRefName}:refs/heads/${headRefName}`,
  ]);
} else {
  console.error("[review] no fixes to push.");
}

// Post the review comment, then mark the PR ready (draft→ready is the handoff + the T7 dedup marker).
// Nothing auto-merges — the merge judgment gate stays with a human (ADR-0008).
const bodyDir = join(tmpdir(), "sandcastle-review");
mkdirSync(bodyDir, { recursive: true });
const bodyFile = join(bodyDir, `review-${number}.md`);
writeFileSync(bodyFile, commentBody, "utf8");
gh(["pr", "comment", pr, ...repoArgs, "--body-file", bodyFile], { create: true });
gh(["pr", "ready", pr, ...repoArgs]);
console.error(
  `[review] posted review on PR #${number} and marked it ready. ` +
    "Stopped there — no auto-merge (human merge gate intact).",
);
