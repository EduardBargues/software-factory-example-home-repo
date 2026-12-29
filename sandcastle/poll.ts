#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runPoller } from "./interface.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd());
const CONFIG_DIR = resolve(process.env.SANDCASTLE_CONFIG_DIR ?? join(REPO_ROOT, ".sandcastle"));
const EXIT_CODES = { finished: 0, failed: 1, refused: 2 };

try {
  process.loadEnvFile(join(CONFIG_DIR, ".env"));
} catch {}

const printLine = (line: string): void =>
  console.error(`[poll ${new Date().toTimeString().slice(0, 8)}] ${line}`);

const { CLAUDE_CODE_OAUTH_TOKEN, ANTHROPIC_API_KEY } = process.env;

const end = await runPoller(process.argv.slice(2), {
  github: fetch,
  checkoutFolder: REPO_ROOT,
  claudeCredentials: { CLAUDE_CODE_OAUTH_TOKEN, ANTHROPIC_API_KEY },
  runTask: async ({ task, repo, number }) => {
    const args = [join(HERE, `run-${task}.ts`), String(number), "--post", "--repo", repo];
    execFileSync("node", args, { stdio: "inherit" });
  },
  wait: (seconds) => new Promise((resume) => setTimeout(resume, seconds * 1000)),
  printLine,
});
if (end.result !== "finished") printLine(end.reason);
process.exitCode = EXIT_CODES[end.result];
