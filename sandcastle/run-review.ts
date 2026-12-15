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
import { buildReviewReport } from "./review-report.ts";

const MODEL = process.env.SANDCASTLE_REVIEW_MODEL ?? "claude-opus-4-8";
const STACK = "python";

const MAX_TURNS = Number(process.env.SANDCASTLE_REVIEW_MAX_TURNS ?? 250);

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
  process.env.SANDCASTLE_PROMPT ?? join(HERE, "..", "prompts", STACK, "review.prompt.md"),
);

try {
  process.loadEnvFile(join(CONFIG_DIR, ".env"));
} catch {}

function parseArgs(argv: string[]): { post: boolean; repo: string | null; pr: string } {
  const out: { post: boolean; repo: string | null; pr: string | null } = {
    post: false,
    repo: null,
    pr: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--post") out.post = true;
    else if (a === "--dry-run") out.post = false;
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

const { pr, post, repo } = parseArgs(process.argv.slice(2));
const repoArgs = repo ? ["--repo", repo] : [];
const remote = repo ? `https://github.com/${repo}.git` : "origin";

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

console.error(`[review] PR #${number} — fetching ${headRefName} + ${BASE_BRANCH} from ${remote}…`);
git(["fetch", "--no-tags", remote, BASE_BRANCH]);
const baseSha = git(["rev-parse", "FETCH_HEAD"]).trim();
git(["fetch", "--no-tags", remote, headRefName]);
const headSha = git(["rev-parse", "FETCH_HEAD"]).trim();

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

mkdirSync(join(REPO_ROOT, ".factory"), { recursive: true });

const diff = git(["diff", `${baseSha}...${headSha}`]);
writeFileSync(join(REPO_ROOT, ".factory", "diff.patch"), diff, "utf8");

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

console.error(
  `[review] PR #${number} — sandcastle Seatbelt sandbox, model ${MODEL}, branch ${headRefName}…`,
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

const commits = result.commits ?? [];

if (result.preservedWorktreePath) {
  console.error(
    `[review] working tree NOT clean — the agent left uncommitted changes in\n` +
      `  ${result.preservedWorktreePath}\n` +
      "Refusing to proceed: any fix must be committed through the brakes.",
  );
  process.exit(1);
}
const newHead = gitTry(["rev-parse", headRefName]);
const fixesMade = commits.length > 0 || (newHead !== null && newHead !== headSha);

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
