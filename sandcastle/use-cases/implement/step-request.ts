import { isTicketNumber, REPO, refused } from "./request.ts";

export type ImplementStepRequest =
  | { kind: "check"; base: string; head: string }
  | {
      kind: "publish";
      ticket: number;
      repo: string;
      head: string;
      ticketTitle: string;
      summaryFile: string;
    }
  | { kind: "refused"; reason: string };

export type AcceptedImplementStep = Exclude<ImplementStepRequest, { kind: "refused" }>;

const STEP_USAGE =
  "usage: cloud.ts implement check <base-commit> <head-commit> | publish <ticket> <owner/name> <head-commit> <ticket-title> <summary-file>";

const COMMIT = /^[0-9a-f]{40}$/;

type StepReader = { takes: number; read: (args: string[]) => ImplementStepRequest };

const STEP_READERS = new Map<string, StepReader>([
  [
    "check",
    {
      takes: 2,
      read(args) {
        const [base, head] = args as [string, string];
        const notCommit = [base, head].find((commit) => !COMMIT.test(commit));
        return notCommit === undefined
          ? { kind: "check", base, head }
          : refused(`${notCommit} is not a commit`);
      },
    },
  ],
  [
    "publish",
    {
      takes: 5,
      read(args) {
        const [ticket, repo, head, ticketTitle, summaryFile] = args as [
          string,
          string,
          string,
          string,
          string,
        ];
        if (!isTicketNumber(ticket)) return refused(`${ticket} is not a ticket number`);
        if (!REPO.test(repo)) return refused(`${repo} is not an owner/name`);
        if (!COMMIT.test(head)) return refused(`${head} is not a commit`);
        return { kind: "publish", ticket: Number(ticket), repo, head, ticketTitle, summaryFile };
      },
    },
  ],
]);

function readStep([step, ...args]: readonly string[]): ImplementStepRequest {
  if (!step) return refused("no step given");
  const reader = STEP_READERS.get(step);
  if (!reader) return refused(`unknown step: ${step}`);
  if (args.length !== reader.takes) {
    return refused(`${step} takes ${reader.takes} arguments, not ${args.length}`);
  }
  if (args.some((arg) => !arg.trim())) return refused(`${step} was given an empty argument`);
  return reader.read(args);
}

export function readImplementStep(args: readonly string[]): ImplementStepRequest {
  const step = readStep(args);
  return step.kind === "refused" ? refused(`${step.reason}\n${STEP_USAGE}`) : step;
}
