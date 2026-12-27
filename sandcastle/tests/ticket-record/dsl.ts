import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { recordTicket } from "../../interface.ts";
import type { TicketRecord, TicketRecordRefusal, TicketRecording } from "../../interface.ts";
import { fakeGh } from "../fakes/gh.ts";
import type { FakeGh } from "../fakes/gh.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeGithub } from "../fakes/github.ts";
import type { FakeRepo } from "../fakes/github-repo.ts";

type Task = keyof TicketRecord["tasks"];

type FinishedCycle = { ticket?: number; pr?: number; at?: string };

type TokenCounts = [input: number, output: number, cacheRead: number, cacheCreation: number];

type Run = {
  minutes?: number;
  dollars?: number;
  tokens?: TokenCounts;
  model?: string;
  at?: string;
  of?: number;
  ending?: Ending;
};

type Ending =
  | "needs-a-human"
  | "easy-call"
  | "pr-opened"
  | "changes-required"
  | "fixed"
  | "report"
  | "failure";

type ActionsRun = { at?: string; of?: number; kept?: boolean };

type TaskSplit = { runs: number; agent_minutes: number; cost_usd: number; tokens: TokenCounts };

type Scenario = {
  ticket: number;
  pr: number;
  repo: FakeRepo;
  github: FakeGithub;
  gh: FakeGh;
  runs: number;
  recording?: TicketRecording;
};

const REPO = "acme/shop";
const RECORDS = "ticket-records.jsonl";
const MAIN = { "README.md": "# Shop\n" };

const tokensOf = ([input, output, cache_read, cache_creation]: TokenCounts) => ({
  input,
  output,
  cache_read,
  cache_creation,
});

const OUTCOME_OF: Record<Ending, string> = {
  "needs-a-human": "verdict",
  "easy-call": "verdict",
  "pr-opened": "pr-opened",
  "changes-required": "review-blocked",
  fixed: "review-ready",
  report: "report",
  failure: "failure",
};

const GOOD_ENDING: Record<Task, Ending> = {
  explore: "easy-call",
  implement: "pr-opened",
  review: "fixed",
  retro: "report",
};

const summaryOf = (
  task: Task,
  { minutes = 1, dollars, tokens, model, at, ending = GOOD_ENDING[task] }: Run,
): string =>
  JSON.stringify({
    schema_version: 1,
    task,
    runner: "cloud",
    model: model ?? "claude-opus-5-6",
    started_at: at ?? "2026-12-27T10:00:00.000Z",
    duration_ms: minutes * 60_000,
    outcome: OUTCOME_OF[ending],
    detail: ending,
    ...(dollars === undefined ? {} : { cost_usd: dollars }),
    ...(tokens === undefined ? {} : { tokens: tokensOf(tokens) }),
  });

const keepArtifact = (scenario: Scenario, name: string, expired = false): number => {
  const runId = 5000 + ++scenario.runs;
  scenario.repo.artifacts.push({ id: scenario.runs, name, runId, expired });
  return runId;
};

const runName = (scenario: Scenario, task: Task, of?: number): string => {
  const own = task === "explore" || task === "implement" ? scenario.ticket : scenario.pr;
  return `run-${task}-${of ?? own}-${5001 + scenario.runs}-1`;
};

const keepRun = (scenario: Scenario, task: Task, summary: string, of?: number): void => {
  const artifact = runName(scenario, task, of);
  const id = keepArtifact(scenario, artifact);
  scenario.gh.keep({ id, artifact, files: { "run-summary.json": summary } });
};

const pullOf = ({ repo, pr }: Scenario): FakeRepo["pulls"][number] =>
  repo.pulls.find(({ number }) => number === pr) ?? assert.fail("GitHub's fake has no such PR");

const recordFor = (pr: number): Omit<TicketRecord, "tasks"> => ({
  ticket: pr - 1,
  pr,
  outcome: "merged",
  finished_at: "2026-12-20T00:00:00Z",
  stops: 0,
  failed_runs: 0,
  agent_minutes: 1,
  cost_usd: 99,
  cost_complete: true,
});

const storedRecords = ({ repo }: Scenario): TicketRecord[] => {
  const text = repo.branches.metrics?.[RECORDS] ?? "";
  assert.ok(text === "" || text.endsWith("\n"), "the last record has no line end");
  return text
    .split("\n")
    .slice(0, -1)
    .map((line) => JSON.parse(line));
};

const notImplemented = (): never => assert.fail("not implemented");

export const given = {
  a_merged_pr(t: TestContext, cycle: FinishedCycle = {}): Scenario {
    const repo: FakeRepo = { pulls: [], artifacts: [], branches: { main: { ...MAIN } } };
    const github = fakeGithub(t, ["GET issue"], repo);
    const scenario = { ticket: 0, pr: 0, repo, github, gh: fakeGh(t, REPO), runs: 0 };
    given.another_merged_pr(scenario, cycle);
    return scenario;
  },

  another_merged_pr(
    scenario: Scenario,
    { ticket = 7, pr = 9, at = "2026-12-27T11:46:13Z" }: FinishedCycle,
  ): void {
    Object.assign(scenario, { ticket, pr });
    scenario.github.issues.push(
      newIssue({ repo: REPO, number: ticket, title: "Poll each repo once", state: "closed" }),
    );
    scenario.repo.pulls.push({
      number: pr,
      branch: `agent/implement/issue-${ticket}`,
      state: "closed",
      closedAt: at,
      merged: true,
    });
  },

  a_pr_closed_unmerged(t: TestContext, cycle: FinishedCycle = {}): Scenario {
    const scenario = given.a_merged_pr(t, cycle);
    pullOf(scenario).merged = false;
    return scenario;
  },

  an_open_pr(t: TestContext): Scenario {
    const scenario = given.a_merged_pr(t);
    Object.assign(pullOf(scenario), { state: "open", closedAt: null, merged: false });
    return scenario;
  },

  the_prs_branch_is(scenario: Scenario, branch: string): void {
    pullOf(scenario).branch = branch;
  },

  the_ticket_is_titled({ github }: Scenario, title: string): void {
    for (const issue of github.issues) issue.title = title;
  },

  the_ticket_was_deleted({ github }: Scenario): void {
    github.issues = [];
  },

  a_kept_run(scenario: Scenario, task: Task, run: Run): void {
    keepRun(scenario, task, summaryOf(task, { dollars: 1, ...run }), run.of);
  },

  a_kept_run_without_a_cost(scenario: Scenario, task: Task, run: { minutes: number }): void {
    keepRun(scenario, task, summaryOf(task, run));
  },

  a_run_whose_summary_is(scenario: Scenario, task: Task, summary: string): void {
    keepRun(scenario, task, summary);
  },

  a_run_that_cannot_be_downloaded(scenario: Scenario, task: Task): void {
    keepArtifact(scenario, runName(scenario, task));
  },

  an_expired_run(scenario: Scenario, task: Task): void {
    keepArtifact(scenario, runName(scenario, task), true);
  },

  a_failed_run(_scenario: Scenario, _task: Task, _run?: ActionsRun): void {
    notImplemented();
  },

  a_timed_out_run(_scenario: Scenario, _task: Task, _run?: ActionsRun): void {
    notImplemented();
  },

  a_run_that_passed(_scenario: Scenario, _task: Task): void {
    notImplemented();
  },

  a_run_that_passed_on_its_second_attempt(_scenario: Scenario, _task: Task): void {
    notImplemented();
  },

  a_skipped_run(_scenario: Scenario, _task: Task): void {
    notImplemented();
  },

  many_skipped_runs(_scenario: Scenario, _task: Task, _count: number): void {
    notImplemented();
  },

  a_run_cancelled_in_the_queue(_scenario: Scenario, _task: Task): void {
    notImplemented();
  },

  a_run_cancelled_during_setup(_scenario: Scenario, _task: Task): void {
    notImplemented();
  },

  the_retro_has_just_failed(_scenario: Scenario): void {
    notImplemented();
  },

  an_artifact_that_is_no_run(scenario: Scenario, name: string): void {
    keepArtifact(scenario, name);
  },

  records_for({ repo }: Scenario, prs: number[]): void {
    const lines = prs.map((pr) => `${JSON.stringify(recordFor(pr))}\n`);
    repo.branches.metrics = { [RECORDS]: lines.join("") };
  },

  the_stored_records_are({ repo }: Scenario, text: string): void {
    repo.branches.metrics = { [RECORDS]: text };
  },

  a_record_lands_at_the_same_moment({ repo }: Scenario, pr: number): void {
    repo.onceContentsAreRead = () => {
      const { metrics } = repo.branches;
      assert.ok(metrics, "there is no metrics branch");
      metrics[RECORDS] += `${JSON.stringify(recordFor(pr))}\n`;
    };
  },

  github_is_down({ github }: Scenario): void {
    github.outage = { status: 503, message: "Service Unavailable" };
  },
};

export const when = {
  async the_ticket_is_recorded(scenario: Scenario, { pr }: { pr?: number } = {}): Promise<void> {
    scenario.recording = await recordTicket(
      { repo: REPO, number: pr ?? scenario.pr },
      { github: scenario.github.fetch },
    );
  },
};

export const outcome = {
  the_recording_ended_with({ recording }: Scenario, totals: Omit<TicketRecord, "tasks">): void {
    assert.ok(recording?.result === "recorded", JSON.stringify(recording));
    const { tasks: _, ...recorded } = recording.record;
    assert.deepEqual(recorded, totals);
  },

  the_record_split_by_task({ recording }: Scenario, expected: Record<Task, TaskSplit>): void {
    const tasks = Object.entries(expected).map(([task, { tokens, ...numbers }]) => [
      task,
      { ...numbers, tokens: tokensOf(tokens) },
    ]);
    const record = { tasks: Object.fromEntries(tasks) };
    assert.partialDeepStrictEqual(recording, { result: "recorded", record });
  },

  the_tasks_used({ recording }: Scenario, expected: Record<Task, string[]>): void {
    assert.ok(recording?.result === "recorded", JSON.stringify(recording));
    const used = Object.entries(recording.record.tasks).map(([task, { models }]) => [task, models]);
    assert.deepEqual(Object.fromEntries(used), expected);
  },

  the_tasks_failed({ recording }: Scenario, expected: Record<Task, number>): void {
    assert.ok(recording?.result === "recorded", JSON.stringify(recording));
    const { tasks } = recording.record;
    const failed = Object.entries(tasks).map(([task, { failed_runs }]) => [task, failed_runs]);
    assert.deepEqual(Object.fromEntries(failed), expected);
  },

  the_record_said({ recording }: Scenario, expected: Partial<TicketRecord>): void {
    assert.partialDeepStrictEqual(recording, { result: "recorded", record: expected });
  },

  it_was_skipped({ recording }: Scenario): void {
    assert.deepEqual(recording, { result: "skipped", reason: "throwaway-ticket" });
  },

  it_was_refused({ recording }: Scenario, reason: TicketRecordRefusal): void {
    assert.deepEqual(recording, { result: "refused", reason });
  },

  github_failed({ recording }: Scenario, error: string): void {
    assert.ok(recording?.result === "failed", JSON.stringify(recording));
    assert.equal(recording.failure.reason, "github-failed");
    assert.ok(recording.failure.error.startsWith(error), recording.failure.error);
  },

  a_run_was_unreadable({ recording }: Scenario, task: Task, error: RegExp): void {
    assert.ok(recording?.result === "failed", JSON.stringify(recording));
    const { failure } = recording;
    assert.ok(failure.reason === "unreadable-run", JSON.stringify(failure));
    assert.ok(failure.run.startsWith(`run-${task}-`), failure.run);
    assert.match(failure.error, error);
  },

  the_stored_records_were_unreadable({ recording }: Scenario, error: RegExp): void {
    assert.ok(recording?.result === "failed", JSON.stringify(recording));
    assert.equal(recording.failure.reason, "unreadable-records");
    assert.match(recording.failure.error, error);
  },

  the_stored_records_still_are({ repo }: Scenario, text: string): void {
    assert.equal(repo.branches.metrics?.[RECORDS], text);
  },

  the_records_are_for(scenario: Scenario, prs: number[]): void {
    assert.deepEqual(
      storedRecords(scenario).map(({ pr }) => pr),
      prs,
    );
  },

  the_stored_record_cost(scenario: Scenario, pr: number, dollars: number): void {
    assert.equal(storedRecords(scenario).find((record) => record.pr === pr)?.cost_usd, dollars);
  },

  there_are_no_records({ repo }: Scenario): void {
    assert.equal(repo.branches.metrics, undefined);
  },

  the_metrics_branch_holds_only_the_records({ repo }: Scenario): void {
    assert.deepEqual(Object.keys(repo.branches.metrics ?? {}), [RECORDS]);
  },

  main_is_unchanged({ repo }: Scenario): void {
    assert.deepEqual(repo.branches.main, MAIN);
  },
};
