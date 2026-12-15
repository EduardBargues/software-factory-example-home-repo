#!/usr/bin/env node
// Hub-owned UNIFIED local orchestrator loop (grill-bot wayfinder T7 #56 → build #70; ADR-0008).
//
// The ENGINE poller — lives once in the hub, pulled at @v0 into the per-ref cache next to the three
// runners it composes (run-explore.ts, run-implement.ts, run-review.ts). It SUPERSEDES the
// explore-only poll-explore.mjs (T9 #60): one loop drives all three local stages. Like the cloud
// orchestrator it is label-driven, but with NO inbound exposure (corporate-workstation posture): it
// POLLS with outbound `gh` on an interval — not a webhook, not a self-hosted Actions runner.
//
// Each tick it builds ONE priority-ordered candidate list across the stages and runs ONE unit of
// work, then re-polls immediately (drain) — sleeping the interval only when nothing is runnable:
//
//   1. review    — open DRAFT PR      sf:local + agent:review   → run-review.ts <pr> --post
//   2. implement — open issue         sf:local + agent:implement, NO open PR on
//                                     sandcastle-implement/issue-N → run-implement.ts <n> --post
//   3. explore   — open issue         sf:local + agent:explore, no verdict:* label
//                                                               → run-explore.ts <n> --post
//
// Review-first limits work-in-progress (a fresh PR is reviewed before the next implement starts);
// explore is lowest (read-only, inert, nothing downstream waits on it). Within a stage: oldest first.
//
// Dedup (T7 #56) — each stage's own durable marker, plus one in-memory guard:
//   - explore   → the verdict:* label the runner stamps (T5 #53).
//   - implement → PR existence: the runner opens a PR on sandcastle-implement/issue-N.
//   - review    → draft state: the runner's `gh pr ready` (draft→ready) excludes the PR.
//   - attempted-set (per process) so a failed / unparseable run can't re-fire every tick.
//     Restart the loop to retry.
//
// Blocked = silent skip (ADR-0004, as T9): an explore/implement issue with open `blockedBy`
// dependencies is logged and skipped — no comment, no label — and self-heals once blockers close.
// Review PRs have no blocker pre-check (CI / conflicts are the human's call at the merge gate).
//
// AUTHORITY BOUNDARY (ADR-0008): this loop applies NO labels and merges NOTHING. The only hop that
// advances on its own is implement→review, and that is the implement runner stamping agent:review
// on its draft PR. Human gates stay: ENTRY (a human applies sf:local + a stage trigger) and MERGE.
//
// Usage (normally invoked via the child seed: ./.sandcastle/start.sh [poll] [flags]):
//   node poll.ts [--repo owner/name] [--interval 60] [--once] [--dry-run]
//
//   --interval  seconds to sleep when idle (default 60; gentle on gh rate limits).
//   --once      run a single tick (at most ONE unit of work) and exit.
//   --dry-run   query + print the ordered plan and the unit it WOULD run; never invokes a runner.
//               Read-only (gh list/view only) — safe against a live repo.
//
// Every tick prints a heartbeat (T7 Q12) so a dev sees healthy-but-idle, not silence:
//   [poll 14:03:07] 0 PRs to review · 0 to implement · 0 to explore
//
// Target & config come from the environment (set by the seed), inherited by the runner child:
// SANDCASTLE_TARGET_REPO, SANDCASTLE_CONFIG_DIR. Auth: the runners' Seatbelt sandbox needs a token
// in the environment (CLAUDE_CODE_OAUTH_TOKEN or ANTHROPIC_API_KEY), checked up front so the loop
// fails fast; host-side gh calls use the DEVELOPER'S OWN gh auth (never FACTORY_PAT).

import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { messageOf } from "./errors.ts";
import { gh } from "./gh.ts";

const HERE = dirname(fileURLToPath(import.meta.url)); // the cache dir — the runners sit beside it

export const OWNER_LABEL = "sf:local";
export const VERDICT_PREFIX = "verdict:";
export const IMPLEMENT_BRANCH_PREFIX = "sandcastle-implement/issue-";

// Priority order = array order. `runner` is the sibling engine; `kind` is what the number names.
export type StageName = "review" | "implement" | "explore";

export type Stage = {
  stage: StageName;
  trigger: string;
  kind: "pr" | "issue";
  runner: string;
  blockable: boolean;
};

export type Candidate = { stage: StageName; kind: Stage["kind"]; number: number; title: string };
export type Excluded = Candidate & { reason: string };

type Label = { name: string };
type Item = { number: number; title?: string };

export type RawQuery = {
  reviewPrs?: (Item & { isDraft?: boolean })[];
  implementIssues?: (Item & { labels?: Label[] })[];
  exploreIssues?: (Item & { labels?: Label[] })[];
  openPrHeads?: string[];
};

export const STAGES: readonly Stage[] = [
  {
    stage: "review",
    trigger: "agent:review",
    kind: "pr",
    runner: "run-review.ts",
    blockable: false,
  },
  {
    stage: "implement",
    trigger: "agent:implement",
    kind: "issue",
    runner: "run-implement.ts",
    blockable: true,
  },
  {
    stage: "explore",
    trigger: "agent:explore",
    kind: "issue",
    runner: "run-explore.ts",
    blockable: true,
  },
];

export const attemptKey = (c: { stage: string; number: number }): string =>
  `${c.stage}:${c.number}`;

// PURE: raw gh query results → one priority-ordered candidate list (+ what was excluded and why).
//   raw = { reviewPrs, implementIssues, exploreIssues, openPrHeads }
//   reviewPrs:       [{ number, title, isDraft }]     (already sf:local + agent:review, open)
//   implementIssues: [{ number, title, labels }]      (already sf:local + agent:implement, open)
//   exploreIssues:   [{ number, title, labels }]      (already sf:local + agent:explore, open)
//   openPrHeads:     [headRefName, …]                 (every open PR's head branch)
//   attempted:       Set of attemptKey()s already tried this process
export function buildCandidates(
  raw: RawQuery,
  attempted: ReadonlySet<string> = new Set(),
): { candidates: Candidate[]; excluded: Excluded[] } {
  const heads = new Set(raw.openPrHeads ?? []);
  const byStage: Record<StageName, (Item & { excluded: string | null })[]> = {
    review: (raw.reviewPrs ?? []).map((p) => ({
      ...p,
      excluded: p.isDraft ? null : "already ready (reviewed)",
    })),
    implement: (raw.implementIssues ?? []).map((i) => ({
      ...i,
      excluded: heads.has(`${IMPLEMENT_BRANCH_PREFIX}${i.number}`) ? "open PR exists" : null,
    })),
    explore: (raw.exploreIssues ?? []).map((i) => ({
      ...i,
      excluded: (i.labels ?? []).some((l) => l.name.startsWith(VERDICT_PREFIX))
        ? "has verdict:*"
        : null,
    })),
  };

  const candidates: Candidate[] = [];
  const excluded: Excluded[] = [];
  for (const s of STAGES) {
    const items = [...byStage[s.stage]].sort((a, b) => a.number - b.number); // oldest first
    for (const it of items) {
      const c: Candidate = {
        stage: s.stage,
        kind: s.kind,
        number: it.number,
        title: it.title ?? "",
      };
      const reason =
        it.excluded ?? (attempted.has(attemptKey(c)) ? "already attempted this run" : null);
      if (reason) excluded.push({ ...c, reason });
      else candidates.push(c);
    }
  }
  return { candidates, excluded };
}

// PURE: walk the ordered candidates and pick the first runnable one. `blockersOf(c)` returns the
// open-blocker count (only consulted for blockable stages, and only until a pick is found).
export function pickNext(
  candidates: readonly Candidate[],
  blockersOf: (c: Candidate) => number,
): { pick: Candidate | null; skipped: Excluded[] } {
  const skipped: Excluded[] = [];
  for (const c of candidates) {
    const s = STAGES.find((x) => x.stage === c.stage);
    if (s?.blockable) {
      const n = blockersOf(c);
      if (n > 0) {
        skipped.push({ ...c, reason: `blocked by ${n} open issue(s)` });
        continue;
      }
    }
    return { pick: c, skipped };
  }
  return { pick: null, skipped };
}

export function heartbeat(candidates: readonly Candidate[]): string {
  const n = (stage: StageName): number => candidates.filter((c) => c.stage === stage).length;
  return `${n("review")} PRs to review · ${n("implement")} to implement · ${n("explore")} to explore`;
}

// ---------------------------------------------------------------------------------------------
// Side-effecting shell — only runs when executed directly (keeps the pure parts importable/testable).

type PollArgs = { repo: string | null; interval: number; once: boolean; dryRun: boolean };

function parseArgs(argv: string[]): PollArgs {
  const out: PollArgs = { repo: null, interval: 60, once: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--repo") out.repo = argv[++i] ?? null;
    else if (a === "--interval") out.interval = Number(argv[++i]);
    else if (a === "--once") out.once = true;
    else if (a === "--dry-run") out.dryRun = true;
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

function ts(): string {
  return new Date().toTimeString().slice(0, 8);
}

const log = (s: string): void => console.error(`[poll ${ts()}] ${s}`);

async function main(): Promise<void> {
  const CONFIG_DIR = resolve(
    process.env.SANDCASTLE_CONFIG_DIR ??
      join(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd(), ".sandcastle"),
  );
  // Load the child's gitignored .sandcastle/.env so the up-front auth check sees the same
  // credential the runner child will (children inherit this environment). Never printed.
  try {
    process.loadEnvFile(join(CONFIG_DIR, ".env"));
  } catch {
    /* no .env file — rely on the ambient environment */
  }

  const { repo, interval, once, dryRun } = parseArgs(process.argv.slice(2));
  const repoArgs = repo ? ["--repo", repo] : [];

  // Fail fast: without a sandbox credential every runner would abort, so don't loop. A dry run
  // never starts a runner, so it doesn't need one.
  if (!dryRun && !process.env.CLAUDE_CODE_OAUTH_TOKEN && !process.env.ANTHROPIC_API_KEY) {
    console.error(
      "[poll] No sandbox credential in the environment (CLAUDE_CODE_OAUTH_TOKEN or\n" +
        "ANTHROPIC_API_KEY). The Seatbelt sandbox can't use your Keychain login — see\n" +
        "the hub sandcastle README. Set one in .sandcastle/.env, then re-run.",
    );
    process.exit(3);
  }

  const listIssues = (trigger: string): RawQuery["implementIssues"] =>
    JSON.parse(
      gh([
        "issue",
        "list",
        ...repoArgs,
        "--state",
        "open",
        "--label",
        OWNER_LABEL,
        "--label",
        trigger, // two --label flags = AND
        "--json",
        "number,title,labels",
        "--limit",
        "100",
      ]),
    );

  // One query per surface per tick. openPrHeads is a single call covering every implement
  // candidate's "is there an open PR for sandcastle-implement/issue-N?" check (the runner's own
  // idempotent `gh pr list --head` guard, batched).
  function query(): RawQuery {
    return {
      reviewPrs: JSON.parse(
        gh([
          "pr",
          "list",
          ...repoArgs,
          "--state",
          "open",
          "--label",
          OWNER_LABEL,
          "--label",
          "agent:review",
          "--json",
          "number,title,isDraft",
          "--limit",
          "100",
        ]),
      ),
      implementIssues: listIssues("agent:implement"),
      exploreIssues: listIssues("agent:explore"),
      openPrHeads: JSON.parse(
        gh([
          "pr",
          "list",
          ...repoArgs,
          "--state",
          "open",
          "--json",
          "headRefName",
          "--limit",
          "200",
        ]),
      ).map((p: { headRefName: string }) => p.headRefName),
    };
  }

  // Mirror the cloud gate (ADR-0004): count open (possibly cross-repo) blockers.
  function openBlockers(c: Candidate): number {
    try {
      const raw = gh([
        "issue",
        "view",
        String(c.number),
        ...repoArgs,
        "--json",
        "blockedBy",
        "--jq",
        '[.blockedBy.nodes[] | select(.state=="OPEN")] | length',
      ]);
      return parseInt(raw.trim(), 10) || 0;
    } catch {
      return 0; // dependency field unavailable → don't block the run (as T9)
    }
  }

  const attempted = new Set<string>(); // attemptKey()s tried this process lifetime — restart to retry

  // One tick. Returns "ran" (a unit ran → drain: re-poll now), "idle", or "error".
  function tick(): "ran" | "idle" | "error" {
    let raw: RawQuery;
    try {
      raw = query();
    } catch (err) {
      log(`could not query ${repo ?? "this repo"}: ${messageOf(err)}`);
      return "error";
    }
    const { candidates, excluded } = buildCandidates(raw, attempted);
    log(heartbeat(candidates));

    if (dryRun) {
      for (const e of excluded) log(`  excluded ${e.stage} #${e.number} — ${e.reason}`);
      candidates.forEach((c, i) => log(`  ${i + 1}. ${c.stage} #${c.number} "${c.title}"`));
    }

    const { pick, skipped } = pickNext(candidates, openBlockers);
    // Silent skip (ADR-0004): log only — no comment, no label, NOT added to attempted (self-heals).
    for (const s of skipped) log(`skip ${s.stage} #${s.number} "${s.title}" — ${s.reason}.`);
    if (!pick) return "idle";

    const s = STAGES.find((x) => x.stage === pick.stage);
    if (!s) return "error";
    const args = [join(HERE, s.runner), String(pick.number), "--post", ...repoArgs];
    if (dryRun) {
      log(`WOULD RUN ${pick.stage} #${pick.number}: node ${s.runner} ${args.slice(1).join(" ")}`);
      return "idle"; // nothing ran — don't drain (would hot-loop on the same pick)
    }

    attempted.add(attemptKey(pick)); // one attempt per unit per process, success or failure
    log(`${pick.stage} ${pick.kind === "pr" ? "PR" : "issue"} #${pick.number} "${pick.title}" …`);
    try {
      // Compose the tracked runner — isolation, auth, sandbox, host write-back all live there.
      execFileSync("node", args, { stdio: "inherit", env: process.env });
    } catch (err) {
      // Stays in the attempted-set so it can't loop; a human inspects the output above.
      log(`${pick.stage} #${pick.number} failed: ${messageOf(err)}`);
    }
    return "ran";
  }

  if (once) {
    process.exit(tick() === "error" ? 1 : 0);
  }

  log(
    `watching ${repo ?? "this repo"} (review > implement > explore, ${OWNER_LABEL}-owned) — ` +
      `idle interval ${interval}s${dryRun ? ", DRY RUN" : ""}. Ctrl-C to stop.`,
  );
  // Foreground loop (T9 Q3): observable, Ctrl-C to stop. Daemonising (launchd/nohup) + file logging
  // stay fog (the P2 observability item) until the foreground loop annoys.
  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (tick() !== "ran") await new Promise((r) => setTimeout(r, interval * 1000));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
