export type Elapsed = {
  before_start: number;
  working: number;
  waiting_for_human: number;
  between_runs: number;
};

export type TimedRun = { started_at: string; duration_ms: number; isStop: boolean };

const minutes = (milliseconds: number): number => Math.round(milliseconds / 6000) / 10;

export function elapsedOf(runs: TimedRun[], from: number, to: number): Elapsed | null {
  if (runs.length === 0) return null;
  const spent: Elapsed = { before_start: 0, working: 0, waiting_for_human: 0, between_runs: 0 };
  let reached = from;
  let idle: keyof Elapsed = "before_start";
  const spendUntil = (moment: number, on: keyof Elapsed): void => {
    const until = Math.min(moment, to);
    spent[on] += Math.max(0, until - reached);
    reached = Math.max(reached, until);
  };
  const inOrder = runs.toSorted((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  for (const { started_at, duration_ms, isStop } of inOrder) {
    const start = Date.parse(started_at);
    spendUntil(start, idle);
    spendUntil(start + duration_ms, "working");
    idle = isStop ? "waiting_for_human" : "between_runs";
  }
  spendUntil(to, "waiting_for_human");
  return {
    before_start: minutes(spent.before_start),
    working: minutes(spent.working),
    waiting_for_human: minutes(spent.waiting_for_human),
    between_runs: minutes(spent.between_runs),
  };
}
