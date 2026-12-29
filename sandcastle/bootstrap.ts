#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { exitStatusOf, messageOf } from "./errors.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

const TASKS: Record<string, readonly [string, ...string[]]> = {
  explore: ["local.ts", "explore"],
  implement: ["local.ts", "implement"],
  review: ["run-review.ts"],
  retro: ["local.ts", "retro"],
  poll: ["poll.ts"],
};

const [task, ...rest] = process.argv.slice(2);
const command = task !== undefined && Object.hasOwn(TASKS, task) ? TASKS[task] : undefined;
if (command === undefined) {
  console.error(
    `Usage: node bootstrap.ts <${Object.keys(TASKS).join("|")}> [args…]\n` +
      (task ? `Unknown task: ${task}` : "No task given."),
  );
  process.exit(2);
}

const lockPath = join(HERE, "package-lock.json");
if (!existsSync(lockPath)) {
  console.error(`[bootstrap] package-lock.json missing in ${HERE} — the cache is incomplete.`);
  process.exit(1);
}
const lockHash = createHash("sha256").update(readFileSync(lockPath)).digest("hex");
const stampPath = join(HERE, "node_modules", ".sandcastle-npm-ci-stamp");
const fresh = existsSync(stampPath) && readFileSync(stampPath, "utf8").trim() === lockHash;

if (!fresh) {
  console.error("[bootstrap] installing engine dependencies (npm ci --omit=dev)…");
  try {
    execFileSync("npm", ["ci", "--omit=dev"], { cwd: HERE, stdio: "inherit" });
  } catch (err) {
    console.error(`[bootstrap] npm ci failed: ${messageOf(err)}`);
    process.exit(1);
  }
  writeFileSync(stampPath, lockHash + "\n", "utf8");
} else {
  console.error("[bootstrap] engine dependencies up to date (cache hit).");
}

const [engineFile, ...taskArgs] = command;
try {
  execFileSync("node", [join(HERE, engineFile), ...taskArgs, ...rest], {
    stdio: "inherit",
    env: process.env,
  });
} catch (err) {
  process.exit(exitStatusOf(err));
}
