#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { messageOf } from "./errors.ts";
import { gh } from "./gh.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

export const OWNER_LABEL = "sf:local";
export const VERDICT_PREFIX = "verdict:";
export const IMPLEMENT_BRANCH_PREFIX = "sandcastle-implement/issue-";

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
    const items = [...byStage[s.stage]].sort((a, b) => a.number - b.number);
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
  try {
    process.loadEnvFile(join(CONFIG_DIR, ".env"));
  } catch {}

  const { repo, interval, once, dryRun } = parseArgs(process.argv.slice(2));
  const repoArgs = repo ? ["--repo", repo] : [];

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
        trigger,
        "--json",
        "number,title,labels",
        "--limit",
        "100",
      ]),
    );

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
      return 0;
    }
  }

  const attempted = new Set<string>();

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
    for (const s of skipped) log(`skip ${s.stage} #${s.number} "${s.title}" — ${s.reason}.`);
    if (!pick) return "idle";

    const s = STAGES.find((x) => x.stage === pick.stage);
    if (!s) return "error";
    const args = [join(HERE, s.runner), String(pick.number), "--post", ...repoArgs];
    if (dryRun) {
      log(`WOULD RUN ${pick.stage} #${pick.number}: node ${s.runner} ${args.slice(1).join(" ")}`);
      return "idle";
    }

    attempted.add(attemptKey(pick));
    log(`${pick.stage} ${pick.kind === "pr" ? "PR" : "issue"} #${pick.number} "${pick.title}" …`);
    try {
      execFileSync("node", args, { stdio: "inherit", env: process.env });
    } catch (err) {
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
  // eslint-disable-next-line no-constant-condition
  while (true) {
    if (tick() !== "ran") await new Promise((r) => setTimeout(r, interval * 1000));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main();
}
