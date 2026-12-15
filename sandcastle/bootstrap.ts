#!/usr/bin/env node
// Hub-owned local-runner BOOTSTRAP / dispatcher (home-repo #28; grill-bot wayfinder T2 #54).
//
// The "bulk of bootstrap" that lives in the hub (T2 decision 3): it is PULLED at @v0 into the
// per-ref cache by each child's thin seed, so it gets fixes too. The seed does the irreducible
// minimum (knows the hub + ref, fetches the cache, delegates here); everything after the cache
// exists lives here and is inherited by every child.
//
// Responsibilities:
//   1. Make the engine's dependencies present and reproducible — `npm ci` from the lockfile,
//      guarded by a stamp so it runs ONCE per lockfile, not every invocation. npm lifecycle
//      scripts run UN-SANDBOXED on the host, which is exactly why the whole engine (and this
//      lockfile) is pulled from a reviewed, tagged ref (@v0), not raw main (T2 decision 2).
//   2. Dispatch the requested task to its engine, forwarding the rest of argv and the env
//      (SANDCASTLE_TARGET_REPO / SANDCASTLE_CONFIG_DIR, set by the seed).
//
// Usage (invoked by the seed, not by hand):
//   node bootstrap.ts <task> [task args…]
//     task = explore    ->  run-explore.ts
//     task = implement  ->  run-implement.ts
//     task = review     ->  run-review.ts
//     task = poll       ->  poll.ts  (the unified orchestrator loop, #70)

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { exitStatusOf, messageOf } from "./errors.ts";

const HERE = dirname(fileURLToPath(import.meta.url)); // the engine dir inside the cache

// task -> engine file. Explore, implement, and review all ship today; each rides this same rail.
const TASKS: Record<string, string> = {
  explore: "run-explore.ts",
  implement: "run-implement.ts",
  review: "run-review.ts",
  poll: "poll.ts",
};

const [task, ...rest] = process.argv.slice(2);
const engineFile = task !== undefined && Object.hasOwn(TASKS, task) ? TASKS[task] : undefined;
if (engineFile === undefined) {
  console.error(
    `Usage: node bootstrap.ts <${Object.keys(TASKS).join("|")}> [args…]\n` +
      (task ? `Unknown task: ${task}` : "No task given."),
  );
  process.exit(2);
}

// --- 1. Reproducible deps: npm ci once per lockfile ------------------------------------------
// The stamp lives inside node_modules/ (gitignored, and wiped whenever node_modules is), so it
// can't drift from the installed tree and survives the seed's `git reset --hard` (untracked).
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
  writeFileSync(stampPath, lockHash + "\n", "utf8"); // node_modules now exists (npm ci made it)
} else {
  console.error("[bootstrap] engine dependencies up to date (cache hit).");
}

// --- 2. Dispatch to the task engine ----------------------------------------------------------
const engine = join(HERE, engineFile);
try {
  execFileSync("node", [engine, ...rest], { stdio: "inherit", env: process.env });
} catch (err) {
  // The engine already printed its own diagnostics; exit with its status.
  process.exit(exitStatusOf(err));
}
