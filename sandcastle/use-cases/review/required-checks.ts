import { checkRunsOf } from "../../adapters/github/actions.ts";
import { CHECKS_WAIT_MINUTES } from "./merge-decision.ts";
import type { RequiredChecks } from "./merge-decision.ts";

const REQUIRED_CHECKS: readonly string[] = ["brakes", "tests / gaps", "review / verdict"];
const PASSING: readonly (string | null)[] = ["success", "neutral", "skipped"];
const POLL_MS = 60_000;
const POLLS = CHECKS_WAIT_MINUTES;

type ChecksState = { checks: RequiredChecks; failed: string[] };

async function checksOf(repo: string, head: string, github: typeof fetch): Promise<ChecksState> {
  const runs = (await checkRunsOf(repo, head, github)).toSorted((a, b) => b.id - a.id);
  const latest = REQUIRED_CHECKS.map((name) => ({ name, run: runs.find((r) => r.name === name) }));
  const failed = latest
    .filter(({ run }) => run?.finished && !PASSING.includes(run.conclusion))
    .map(({ name }) => name);
  if (failed.length > 0) return { checks: "failed", failed };
  const pending = latest.some(({ run }) => !run?.finished);
  return { checks: pending ? "pending" : "passed", failed };
}

export async function settledChecks(
  repo: string,
  head: string,
  { github, wait }: { github: typeof fetch; wait: (ms: number) => Promise<void> },
): Promise<ChecksState> {
  let state = await checksOf(repo, head, github);
  for (let poll = 0; poll < POLLS && state.checks === "pending"; poll++) {
    await wait(POLL_MS);
    state = await checksOf(repo, head, github);
  }
  return state;
}
