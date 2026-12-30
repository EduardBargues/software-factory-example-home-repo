#!/usr/bin/env node

import { claudeCode, run } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readReviewRequest, runReview } from "./interface.ts";
import type { ReviewAgentAnswer, ReviewAgentRequest } from "./interface.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd());
const CONFIG_DIR = resolve(process.env.SANDCASTLE_CONFIG_DIR ?? join(REPO_ROOT, ".sandcastle"));
const PROMPT_FILE = resolve(
  process.env.SANDCASTLE_PROMPT ?? join(HERE, "..", "prompts", "python", "review.prompt.md"),
);
const LOGS_DIR = join(CONFIG_DIR, "logs");
const STAGED_FILES = ["diff.patch", "spec.md", "base.sha", "pr-body.md"];
const USAGE = "Usage: review <pr-number> [--repo owner/name] [--post | --dry-run]";

const COMMITTER = {
  GIT_AUTHOR_NAME: "software-factory",
  GIT_AUTHOR_EMAIL: "software-factory@users.noreply.github.com",
  GIT_COMMITTER_NAME: "software-factory",
  GIT_COMMITTER_EMAIL: "software-factory@users.noreply.github.com",
};

async function claude(request: ReviewAgentRequest): Promise<ReviewAgentAnswer> {
  const { credential, jsonSchema, branch, onOutputLine, sandbox, skillsFolder } = request;
  console.error(
    `[review] ${branch} — sandcastle Seatbelt sandbox, model ${request.model}, hub hooks ${sandbox.hubCommit.slice(0, 12)}…`,
  );
  const login: Record<string, string> =
    credential.kind === "api-key"
      ? { ANTHROPIC_API_KEY: credential.key }
      : { CLAUDE_CODE_OAUTH_TOKEN: credential.token };
  const { stdout, iterations, preservedWorktreePath } = await run({
    agent: claudeCode(request.model, {
      permissionMode: request.permissionMode,
      maxTurns: request.maxTurns,
      extraArgs: [
        "--allowedTools",
        request.allowedTools.join(" "),
        "--disallowedTools",
        request.deniedTools.join(" "),
        "--add-dir",
        skillsFolder,
        "--json-schema",
        jsonSchema,
      ],
    }),
    sandbox: seatbelt({
      env: { ...COMMITTER, ...login, ...sandbox.env },
      mounts: sandbox.mounts,
    }),
    cwd: REPO_ROOT,
    branchStrategy: { type: "branch", branch },
    copyToWorktree: STAGED_FILES.map((name) => join(".factory", name)),
    hooks: {
      sandbox: { onSandboxReady: [{ command: sandbox.setupCommand, timeoutMs: 900_000 }] },
    },
    promptFile: PROMPT_FILE,
    maxIterations: 1,
    logging: {
      type: "file",
      path: join(LOGS_DIR, `${branch.replaceAll("/", "-")}.log`),
      onAgentStreamEvent(event) {
        if (event.type === "raw") onOutputLine(event.line);
      },
    },
  });
  return {
    output: stdout,
    sessionFile: iterations.at(-1)?.sessionFilePath ?? null,
    uncommittedWorktree: preservedWorktreePath ?? null,
  };
}

const request = readReviewRequest(process.argv.slice(2));
if (request.kind === "refused") {
  console.error(`[review] ${request.reason}\n${USAGE}`);
  process.exit(2);
}

const review = await runReview(request, {
  github: fetch,
  claude,
  print: console.log,
  checkout: REPO_ROOT,
  hubFolder: dirname(HERE),
  factoryFolder: join(homedir(), ".factory"),
  home: homedir(),
  settingsFile: join(CONFIG_DIR, ".env"),
  localRunsFolder: LOGS_DIR,
});

if (review.result !== "reviewed") {
  console.error(`[review] ${review.result}: ${review.reason}`);
  process.exitCode = review.result === "refused" ? 2 : 1;
} else if (request.kind === "post") {
  console.error(`[review] posted the review of PR #${request.pr}: ${review.verdict}`);
} else {
  console.error(
    "[review] dry run — pushed and posted nothing; any fixes are on the PR's local branch. Re-run with --post to publish.",
  );
}
