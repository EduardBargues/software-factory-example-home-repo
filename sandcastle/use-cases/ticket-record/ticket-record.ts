import { fail } from "node:assert/strict";

export type FinishedPr = { repo: string; number: number };

export type TaskNumbers = {
  runs: number;
  models: string[];
  agent_minutes: number;
  cost_usd: number;
  tokens: { input: number; output: number; cache_read: number; cache_creation: number };
};

export type TicketRecord = {
  ticket: number;
  pr: number;
  outcome: "merged" | "closed";
  finished_at: string;
  agent_minutes: number;
  cost_usd: number;
  cost_complete: boolean;
  tasks: Record<"explore" | "implement" | "review" | "retro", TaskNumbers>;
};

export type TicketRecordDependencies = { github: typeof fetch };

export type TicketRecordRefusal = "pr-not-found" | "pr-open" | "no-ticket";

export type TicketRecordFailure =
  | { reason: "github-failed"; error: string }
  | { reason: "unreadable-records"; error: string }
  | { reason: "unreadable-run"; run: string; error: string };

export type TicketRecording =
  | { result: "recorded"; record: TicketRecord }
  | { result: "skipped"; reason: "throwaway-ticket" }
  | { result: "refused"; reason: TicketRecordRefusal }
  | { result: "failed"; failure: TicketRecordFailure };

export type RecordTicket = (
  pr: FinishedPr,
  dependencies: TicketRecordDependencies,
) => Promise<TicketRecording>;

const notImplemented = (): never => fail("not implemented");

export const recordTicket: RecordTicket = notImplemented;
