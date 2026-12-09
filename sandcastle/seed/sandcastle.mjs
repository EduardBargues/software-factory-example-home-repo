#!/usr/bin/env node
// Local factory runner — the SEED (home-repo #28; grill-bot wayfinder T2 #54).
//
// This is the one irreducible file a child repo carries. It is the local analogue of a
// caller workflow's single `uses: …@v0` line: it knows the hub + ref, PULLS the engine into a
// shared per-ref cache, and delegates. The engine itself (run-explore / poll-explore /
// bootstrap / its deps) lives ONCE in the hub and is pulled at the moving tag — so an engine
// fix lands once in the hub and every child inherits it with no change here. Keep this file
// thin and stable.
//
// Usage (from the child repo root):
//   node .sandcastle/sandcastle.mjs explore <issue-number> [--post] [--repo owner/name]
//   node .sandcastle/sandcastle.mjs poll    [--interval 60] [--once] [--repo owner/name]
//
// Per-repo config lives beside this file in .sandcastle/: the credential (.env, gitignored,
// per-dev) and the prompt (explore.prompt.md). The hub location + ref are constants below;
// FACTORY_HUB_REPO / FACTORY_HUB_REF env overrides exist only for testing a ref before it is
// released to @v0 — in normal use neither is set.

import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";

// Pull at a MOVING TAG, not raw main and not a SHA (T2 decision 2): auto-latest, reproducible,
// and a safe npm ci (the engine's un-sandboxed install runs only from a reviewed, tagged ref).
const HUB_REPO = process.env.FACTORY_HUB_REPO ??
  "https://github.com/EduardBargues/software-factory-example-home-repo.git";
const HUB_REF = process.env.FACTORY_HUB_REF ?? "v0";

const CONFIG_DIR = dirname(fileURLToPath(import.meta.url)); // this child's .sandcastle/
const TARGET_REPO = resolve(CONFIG_DIR, "..");              // the child repo root
const CACHE = join(homedir(), ".factory", "sandcastle", HUB_REF);

function git(args, opts = {}) {
  execFileSync("git", args, { stdio: "inherit", ...opts });
}

// Ensure the per-ref cache holds the hub @ HUB_REF. Mirrors load-shared-skills: init + fetch the
// exact ref (tag/branch/SHA) + checkout FETCH_HEAD. A moving tag is re-fetched each entry so the
// child auto-latests; node_modules (untracked) survives the checkout and is reused.
function ensureCache() {
  if (!existsSync(join(CACHE, ".git"))) {
    mkdirSync(CACHE, { recursive: true });
    git(["init", "-q"], { cwd: CACHE });
    git(["remote", "add", "origin", HUB_REPO], { cwd: CACHE });
  }
  console.error(`[sandcastle] pulling engine ${HUB_REPO}@${HUB_REF} → ${CACHE}`);
  try {
    git(["fetch", "-q", "--depth", "1", "origin", HUB_REF], { cwd: CACHE });
  } catch {
    console.error(
      `[sandcastle] could not fetch ${HUB_REF} from ${HUB_REPO}.\n` +
        "The hub is public — check your network, or that the ref exists (e.g. the v0 tag).",
    );
    process.exit(1);
  }
  git(["checkout", "-q", "-f", "FETCH_HEAD"], { cwd: CACHE });
}

const engineDir = join(CACHE, "sandcastle");
ensureCache();
if (!existsSync(join(engineDir, "bootstrap.mjs"))) {
  console.error(
    `[sandcastle] the hub @${HUB_REF} has no sandcastle/bootstrap.mjs — the engine is not yet\n` +
      "released at this ref. If you just merged home-repo #28, the v0 tag must be moved to the\n" +
      "merge commit before children can pull it.",
  );
  process.exit(1);
}

// Delegate everything after "the cache exists" to the hub bootstrap (the bulk, pulled so it
// gets fixes too): it runs npm ci once, then dispatches the task to its engine. Pass the target
// repo + config dir so the repo-agnostic engine knows what to act on and where .env/prompt are.
try {
  execFileSync("node", [join(engineDir, "bootstrap.mjs"), ...process.argv.slice(2)], {
    stdio: "inherit",
    env: { ...process.env, SANDCASTLE_TARGET_REPO: TARGET_REPO, SANDCASTLE_CONFIG_DIR: CONFIG_DIR },
  });
} catch (err) {
  process.exit(typeof err.status === "number" ? err.status : 1);
}
