import type { TestContext } from "node:test";
import { fail } from "node:assert/strict";
import { recordTicket } from "../../interface.ts";
import type { TicketRecord, TicketRecordRefusal, TicketRecording } from "../../interface.ts";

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
};

type TaskSplit = { runs: number; agent_minutes: number; cost_usd: number; tokens: TokenCounts };

type Scenario = { pr: number; github: typeof fetch; recording?: TicketRecording };

type Given = {
  a_merged_pr: (t: TestContext, cycle?: FinishedCycle) => Scenario;
  another_merged_pr: (scenario: Scenario, cycle: FinishedCycle) => void;
  a_pr_closed_unmerged: (t: TestContext, cycle?: FinishedCycle) => Scenario;
  an_open_pr: (t: TestContext) => Scenario;
  the_prs_branch_is: (scenario: Scenario, branch: string) => void;
  the_ticket_is_titled: (scenario: Scenario, title: string) => void;
  the_ticket_was_deleted: (scenario: Scenario) => void;
  a_kept_run: (scenario: Scenario, task: Task, run: Run) => void;
  a_kept_run_without_a_cost: (scenario: Scenario, task: Task, run: { minutes: number }) => void;
  a_run_whose_summary_is: (scenario: Scenario, task: Task, summary: string) => void;
  a_run_that_cannot_be_downloaded: (scenario: Scenario, task: Task) => void;
  an_expired_run: (scenario: Scenario, task: Task) => void;
  an_artifact_that_is_no_run: (scenario: Scenario, name: string) => void;
  records_for: (scenario: Scenario, prs: number[]) => void;
  the_stored_records_are: (scenario: Scenario, text: string) => void;
  a_record_lands_at_the_same_moment: (scenario: Scenario, pr: number) => void;
  github_is_down: (scenario: Scenario) => void;
};

type Then = {
  the_recording_ended_with: (scenario: Scenario, totals: Omit<TicketRecord, "tasks">) => void;
  the_record_split_by_task: (scenario: Scenario, expected: Record<Task, TaskSplit>) => void;
  the_tasks_used: (scenario: Scenario, expected: Record<Task, string[]>) => void;
  the_record_said: (scenario: Scenario, expected: Partial<TicketRecord>) => void;
  it_was_skipped: (scenario: Scenario) => void;
  it_was_refused: (scenario: Scenario, reason: TicketRecordRefusal) => void;
  github_failed: (scenario: Scenario, error: string) => void;
  a_run_was_unreadable: (scenario: Scenario, task: Task, error: RegExp) => void;
  the_stored_records_were_unreadable: (scenario: Scenario, error: RegExp) => void;
  the_stored_records_still_are: (scenario: Scenario, text: string) => void;
  the_records_are_for: (scenario: Scenario, prs: number[]) => void;
  the_stored_record_cost: (scenario: Scenario, pr: number, dollars: number) => void;
  there_are_no_records: (scenario: Scenario) => void;
  the_metrics_branch_holds_only_the_records: (scenario: Scenario) => void;
  main_is_unchanged: (scenario: Scenario) => void;
};

const notImplemented = (): never => fail("not implemented");

export const given: Given = {
  a_merged_pr: notImplemented,
  another_merged_pr: notImplemented,
  a_pr_closed_unmerged: notImplemented,
  an_open_pr: notImplemented,
  the_prs_branch_is: notImplemented,
  the_ticket_is_titled: notImplemented,
  the_ticket_was_deleted: notImplemented,
  a_kept_run: notImplemented,
  a_kept_run_without_a_cost: notImplemented,
  a_run_whose_summary_is: notImplemented,
  a_run_that_cannot_be_downloaded: notImplemented,
  an_expired_run: notImplemented,
  an_artifact_that_is_no_run: notImplemented,
  records_for: notImplemented,
  the_stored_records_are: notImplemented,
  a_record_lands_at_the_same_moment: notImplemented,
  github_is_down: notImplemented,
};

export const when = {
  async the_ticket_is_recorded(scenario: Scenario, { pr }: { pr?: number } = {}): Promise<void> {
    scenario.recording = await recordTicket(
      { repo: "acme/shop", number: pr ?? scenario.pr },
      { github: scenario.github },
    );
  },
};

export const outcome: Then = {
  the_recording_ended_with: notImplemented,
  the_record_split_by_task: notImplemented,
  the_tasks_used: notImplemented,
  the_record_said: notImplemented,
  it_was_skipped: notImplemented,
  it_was_refused: notImplemented,
  github_failed: notImplemented,
  a_run_was_unreadable: notImplemented,
  the_stored_records_were_unreadable: notImplemented,
  the_stored_records_still_are: notImplemented,
  the_records_are_for: notImplemented,
  the_stored_record_cost: notImplemented,
  there_are_no_records: notImplemented,
  the_metrics_branch_holds_only_the_records: notImplemented,
  main_is_unchanged: notImplemented,
};
