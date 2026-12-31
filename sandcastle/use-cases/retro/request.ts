export type RetroRequest =
  | { kind: "dry-run" | "post"; pr: number; repo: string | null }
  | { kind: "refused"; reason: string };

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

export const REPO = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;

const isPositiveNumber = (text: string): boolean =>
  /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text));

const refused = (reason: string): { kind: "refused"; reason: string } => ({
  kind: "refused",
  reason,
});

export function readRetroRequest(args: readonly string[]): RetroRequest {
  const prs: string[] = [];
  const repos: string[] = [];
  const flags = new Set<string>();
  const left = args.values();
  for (const arg of left) {
    if (arg === "--post" || arg === "--dry-run") flags.add(arg);
    else if (arg === "--repo") {
      const repo = left.next().value;
      if (!repo) return refused("--repo needs an owner/name");
      if (!REPO.test(repo)) return refused(`--repo needs an owner/name, not ${repo}`);
      repos.push(repo);
    } else if (!/^\d+$/.test(arg)) return refused(`unknown argument: ${arg}`);
    else if (!isPositiveNumber(arg)) return refused(`${arg} is not a PR number`);
    else prs.push(arg);
  }
  const [pr] = prs;
  if (pr === undefined) return refused("no PR number given");
  if (prs.length > 1) return refused(`several PRs given: ${prs.join(" and ")}`);
  if (repos.length > 1) return refused(`several repos given: ${repos.join(" and ")}`);
  if (flags.size > 1) return refused("--post and --dry-run can't be used together");
  return { kind: flags.has("--post") ? "post" : "dry-run", pr: Number(pr), repo: repos[0] ?? null };
}

type StepReader = { takes: number; read: (args: string[]) => RetroStepRequest };

const STEP_READERS = new Map<string, StepReader>([
  ["schema", { takes: 0, read: () => ({ kind: "schema" }) }],
  [
    "stage",
    {
      takes: 3,
      read(args) {
        const [pr, repo, cycleFile] = args as [string, string, string];
        if (!isPositiveNumber(pr)) return refused(`${pr} is not a PR number`);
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
        if (!isPositiveNumber(ticket)) return refused(`${ticket} is not a ticket number`);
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
        if (!isPositiveNumber(pr)) return refused(`${pr} is not a PR number`);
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
