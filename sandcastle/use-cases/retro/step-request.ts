import { REPO, isPrNumber, refused } from "./request.ts";

export type RetroStepRequest =
  | { kind: "schema" }
  | { kind: "stage"; pr: number; repo: string; cycleFile: string }
  | { kind: "stage-explore"; ticket: number; repo: string; reportFile: string; cycleFile: string }
  | { kind: "post"; reportFile: string; cycleFile: string }
  | { kind: "close"; pr: number; repo: string }
  | { kind: "refused"; reason: string };

export type AcceptedRetroStep = Exclude<RetroStepRequest, { kind: "refused" }>;

const STEP_USAGE =
  "usage: cloud.ts retro schema | stage <pr> <owner/name> <cycle-file> | stage-explore <ticket> <owner/name> <explore-report-file> <cycle-file> | post <report-file> <cycle-file> | close <pr> <owner/name>";
type StepReader = { takes: number; read: (args: string[]) => RetroStepRequest };

const STEP_READERS = new Map<string, StepReader>([
  ["schema", { takes: 0, read: () => ({ kind: "schema" }) }],
  [
    "stage",
    {
      takes: 3,
      read(args) {
        const [pr, repo, cycleFile] = args as [string, string, string];
        if (!isPrNumber(pr)) return refused(`${pr} is not a PR number`);
        if (!REPO.test(repo)) return refused(`${repo} is not an owner/name`);
        return { kind: "stage", pr: Number(pr), repo, cycleFile };
      },
    },
  ],
  [
    "stage-explore",
    {
      takes: 4,
      read(args) {
        const [ticket, repo, reportFile, cycleFile] = args as [string, string, string, string];
        if (!isPrNumber(ticket)) return refused(`${ticket} is not a ticket number`);
        if (!REPO.test(repo)) return refused(`${repo} is not an owner/name`);
        return { kind: "stage-explore", ticket: Number(ticket), repo, reportFile, cycleFile };
      },
    },
  ],
  [
    "post",
    {
      takes: 2,
      read(args) {
        const [reportFile, cycleFile] = args as [string, string];
        return { kind: "post", reportFile, cycleFile };
      },
    },
  ],
  [
    "close",
    {
      takes: 2,
      read(args) {
        const [pr, repo] = args as [string, string];
        if (!isPrNumber(pr)) return refused(`${pr} is not a PR number`);
        if (!REPO.test(repo)) return refused(`${repo} is not an owner/name`);
        return { kind: "close", pr: Number(pr), repo };
      },
    },
  ],
]);

function readStep([step, ...args]: readonly string[]): RetroStepRequest {
  if (!step) return refused("no step given");
  const reader = STEP_READERS.get(step);
  if (!reader) return refused(`unknown step: ${step}`);
  if (args.length !== reader.takes) {
    return refused(`${step} takes ${reader.takes} arguments, not ${args.length}`);
  }
  if (args.some((arg) => !arg.trim())) return refused(`${step} was given an empty argument`);
  return reader.read(args);
}

export function readRetroStep(args: readonly string[]): RetroStepRequest {
  const step = readStep(args);
  return step.kind === "refused" ? refused(`${step.reason}\n${STEP_USAGE}`) : step;
}
