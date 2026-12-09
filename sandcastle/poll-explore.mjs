#!/usr/bin/env node
// Hub-owned local label POLLER (home-repo #28; grill-bot wayfinder T9 #60).
//
// The ENGINE poller — lives once in the hub, pulled at @v0 into the per-ref cache next to
// run-explore.mjs. Turns the hand-invoked explore runner into a label-driven one, the way the
// cloud `agent-explore` workflow is — but with NO inbound exposure (corporate-workstation
// posture): it POLLS with outbound `gh` on an interval, it is not a webhook or a self-hosted
// Actions runner.
//
// Each tick it finds issues carrying the OWNER label `sf:local` AND the stage trigger
// `agent:explore` (the owner axis — wayfinder T3 #51) that do NOT yet carry a `verdict:*`
// label, and runs explore on each by shelling out to the cache-local `run-explore.mjs --post`.
// It COEXISTS with the cloud runner: the developer routes a ticket here by applying `sf:local`.
//
// Usage (normally invoked via the child seed, not directly):
//   node poll-explore.mjs [--repo owner/name] [--interval 60] [--once]
//
//   --interval  seconds between polls (default 60; gentle on gh rate limits).
//   --once      run a single pass and exit (for testing / a cron tick).
//
// Target & config come from the environment (set by the seed), inherited by the run-explore.mjs
// child process: SANDCASTLE_TARGET_REPO, SANDCASTLE_CONFIG_DIR (see run-explore.mjs header).
// The cache is populated ONCE by the seed before this runs; the per-tick child call reuses it
// (same cache dir) and never re-pulls.
//
// Decisions it encodes (T9 #60):
//   - Auto-post. Explore output is an INERT advisory verdict (triggers nothing), so the poller
//     auto-posts it like the cloud does; the human-review-before-publish gate is reserved for
//     runners that emit CODE (implement/review, T6/T7).
//   - Dedup via the verdict label. Posting stamps `verdict:*` (T5 #53), whose presence excludes
//     the issue next tick. An in-memory attempted-set is a second guard so an UNPARSEABLE
//     verdict (no label applied) can't re-run — and re-comment — every tick.
//   - Blocked = silent skip. An issue with open dependency blockers (ADR-0004) is logged and
//     skipped; NO comment, NO label (a poller re-reads state every tick, so the cloud's
//     "comment once" would become spam, and `verdict:blocked` means only "the agent said so").
//     It self-heals: once blockers close it becomes a candidate again.
//
// Auth: same as run-explore.mjs — the Seatbelt sandbox needs a token in the environment
// (CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY); checked up front so the loop fails fast.

import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)); // the cache dir — run-explore.mjs sits beside it
const RUNNER = join(HERE, "run-explore.mjs");
const CONFIG_DIR = resolve(
  process.env.SANDCASTLE_CONFIG_DIR ??
    join(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd(), ".sandcastle"),
);
const OWNER_LABEL = "sf:local";
const STAGE_LABEL = "agent:explore";
const VERDICT_PREFIX = "verdict:";

// Load the child's gitignored .sandcastle/.env if present, so the up-front auth check sees the
// same credential the child runner will. Child processes inherit this environment.
try {
  process.loadEnvFile(join(CONFIG_DIR, ".env"));
} catch {
  /* no .env file — rely on the ambient environment */
}

function parseArgs(argv) {
  const out = { repo: null, interval: 60, once: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--repo") out.repo = argv[++i];
    else if (a === "--interval") out.interval = Number(argv[++i]);
    else if (a === "--once") out.once = true;
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  if (!Number.isFinite(out.interval) || out.interval < 1) {
    console.error("--interval must be a positive number of seconds.");
    process.exit(2);
  }
  return out;
}

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });
}

function ts() {
  return new Date().toISOString().replace("T", " ").slice(0, 19);
}

const { repo, interval, once } = parseArgs(process.argv.slice(2));
const repoArgs = repo ? ["--repo", repo] : [];

// Fail fast: without a sandbox credential every child run would abort, so don't loop.
if (!process.env.CLAUDE_CODE_OAUTH_TOKEN && !process.env.ANTHROPIC_API_KEY) {
  console.error(
    "[poll] No sandbox credential in the environment (CLAUDE_CODE_OAUTH_TOKEN or\n" +
      "ANTHROPIC_API_KEY). The Seatbelt sandbox can't use your Keychain login — see\n" +
      "the hub sandcastle README. Set one in .sandcastle/.env, then re-run.",
  );
  process.exit(3);
}

// Issues attempted this process lifetime — guards against re-running an issue whose verdict
// didn't parse (so no verdict:* label was applied to dedup it). Restart to retry.
const attempted = new Set();

// Candidates: owner-routed to local (sf:local) + explore requested (agent:explore), not yet
// carrying a verdict:* label. `gh issue list` with two --label flags is AND; the verdict:*
// exclusion is applied here since the CLI has no "not-label" filter.
function candidates() {
  const raw = gh([
    "issue", "list", ...repoArgs,
    "--state", "open",
    "--label", OWNER_LABEL,
    "--label", STAGE_LABEL,
    "--json", "number,title,labels",
    "--limit", "100",
  ]);
  return JSON.parse(raw).filter(
    (i) => !i.labels.some((l) => l.name.startsWith(VERDICT_PREFIX)),
  );
}

// Mirror the cloud gate (ADR-0004): count open cross-repo blockers.
function openBlockers(number) {
  try {
    const raw = gh([
      "issue", "view", String(number), ...repoArgs,
      "--json", "blockedBy",
      "--jq", "[.blockedBy.nodes[] | select(.state==\"OPEN\")] | length",
    ]);
    return parseInt(raw.trim(), 10) || 0;
  } catch {
    return 0; // if the dependency field is unavailable, don't block the run
  }
}

function pass() {
  let list;
  try {
    list = candidates();
  } catch (err) {
    console.error(`[poll ${ts()}] could not list issues: ${err.message}`);
    return;
  }
  const fresh = list.filter((i) => !attempted.has(i.number));
  if (fresh.length === 0) {
    console.error(`[poll ${ts()}] no new ${OWNER_LABEL}+${STAGE_LABEL} issues.`);
    return;
  }
  for (const issue of fresh) {
    attempted.add(issue.number); // one attempt per issue per process (see note above)
    const blockers = openBlockers(issue.number);
    if (blockers > 0) {
      // Silent skip (T9 Q1): no comment, no label. Re-becomes a candidate once blockers close —
      // but clear it from the attempted-set so this process picks it up again.
      attempted.delete(issue.number);
      console.error(
        `[poll ${ts()}] skip #${issue.number} "${issue.title}" — blocked by ${blockers} open issue(s).`,
      );
      continue;
    }
    console.error(`[poll ${ts()}] explore #${issue.number} "${issue.title}" …`);
    try {
      // Compose the tracked, tested runner — isolation, auth, sandbox all live there. The
      // SANDCASTLE_* env (target repo + config dir) is inherited via env: process.env.
      // --post applies the verdict comment + sf:local + verdict:* (the dedup marker).
      execFileSync("node", [RUNNER, String(issue.number), "--post", ...repoArgs], {
        stdio: "inherit",
        env: process.env,
      });
    } catch (err) {
      // A failed run stays in the attempted-set so it won't loop; a human can inspect.
      console.error(`[poll ${ts()}] run for #${issue.number} failed: ${err.message}`);
    }
  }
}

if (once) {
  pass();
} else {
  console.error(
    `[poll ${ts()}] watching ${repo ?? "this repo"} for ${OWNER_LABEL}+${STAGE_LABEL} every ${interval}s. Ctrl-C to stop.`,
  );
  // Foreground loop (T9 Q3): observable, Ctrl-C to stop. Daemonising (launchd/nohup) + file
  // logging stay fog (the P2 observability item) until the foreground loop annoys.
  // eslint-disable-next-line no-constant-condition
  while (true) {
    pass();
    await new Promise((r) => setTimeout(r, interval * 1000));
  }
}
