#!/usr/bin/env node

import { run, claudeCode } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir, tmpdir } from "node:os";
import { messageOf, preservedWorktreeOf } from "./errors.ts";
import { gh } from "./gh.ts";

const MODEL = process.env.SANDCASTLE_IMPLEMENT_MODEL ?? "claude-opus-4-8";
const STACK = "python";

const MAX_TURNS = Number(process.env.SANDCASTLE_IMPLEMENT_MAX_TURNS ?? 250);

const SETUP_COMMAND = [
  "uv sync --locked",
  "uv run pre-commit install-hooks",
  'HOOKS_DIR="$(git rev-parse --show-toplevel)/.factory/hooks"',
  'mkdir -p "$HOOKS_DIR"',
  `printf '%s\\n' '#!/usr/bin/env bash' 'exec uv run pre-commit run' > "$HOOKS_DIR/pre-commit"`,
  'chmod +x "$HOOKS_DIR/pre-commit"',
  'git config --global core.hooksPath "$HOOKS_DIR"',
].join(" && ");

const BOT_NAME = "software-factory";
const BOT_EMAIL = "software-factory@users.noreply.github.com";

const HERE = dirname(fileURLToPath(import.meta.url));

const REPO_ROOT = resolve(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd());
const CONFIG_DIR = resolve(process.env.SANDCASTLE_CONFIG_DIR ?? join(REPO_ROOT, ".sandcastle"));
const PROMPT_FILE = resolve(
  process.env.SANDCASTLE_PROMPT ?? join(HERE, "..", "prompts", STACK, "implement.prompt.md"),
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
    else if (a === "--dry-run") out.post = false;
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

function git(args: string[]): string {
  return execFileSync("git", ["-C", REPO_ROOT, ...args], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}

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

const { title, body, number } = JSON.parse(
  gh(["issue", "view", issue, ...repoArgs, "--json", "title,body,number"]),
);

const ticket = `# Ticket #${number}\n\n## Title\n${title ?? ""}\n\n## Body\n${body ?? ""}\n`;
mkdirSync(join(REPO_ROOT, ".factory"), { recursive: true });
writeFileSync(join(REPO_ROOT, ".factory", "ticket.md"), ticket, "utf8");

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

console.error(
  `[implement] issue #${number} — sandcastle Seatbelt sandbox, model ${MODEL}, branch ${BRANCH}…`,
);

const ROOT_PYPROJECT = join(REPO_ROOT, "pyproject.toml");
const uvWalkMounts = existsSync(ROOT_PYPROJECT)
  ? [{ hostPath: ROOT_PYPROJECT, sandboxPath: ROOT_PYPROJECT, readonly: true }]
  : [];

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
    hooks: { sandbox: { onSandboxReady: [{ command: SETUP_COMMAND, timeoutMs: 900_000 }] } },
    promptFile: PROMPT_FILE,
    maxIterations: 1,
  });
} catch (err) {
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

const prBody = (result.stdout ?? "").trim();
const commits = result.commits ?? [];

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

const DEV_GH_CREDENTIAL_ARGS = [
  "-c",
  "credential.helper=",
  "-c",
  "credential.helper=!gh auth git-credential",
];
const pushTarget = repo ? `https://github.com/${repo}.git` : "origin";

console.error(`[implement] pushing ${BRANCH} to ${pushTarget} (dev gh auth)…`);
git([
  ...DEV_GH_CREDENTIAL_ARGS,
  "push",
  "--force-with-lease",
  pushTarget,
  `refs/heads/${BRANCH}:refs/heads/${BRANCH}`,
]);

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

gh(["pr", "edit", prUrl, ...repoArgs, "--add-label", "sf:local", "--add-label", "agent:review"]);
console.error(
  `[implement] labelled PR ${prUrl} with sf:local + agent:review. ` +
    "Stopped at a DRAFT PR — no auto-ready, no auto-merge (human gates intact).",
);
