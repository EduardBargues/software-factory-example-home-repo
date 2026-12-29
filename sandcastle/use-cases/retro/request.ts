export type RetroRequest =
  | { kind: "dry-run" | "post"; pr: number; repo: string | null }
  | { kind: "refused"; reason: string };

export type RetroStepRequest =
  | { kind: "schema" }
  | { kind: "stage"; pr: number; repo: string; cycleFile: string }
  | { kind: "post"; reportFile: string; cycleFile: string }
  | { kind: "refused"; reason: string };

export type AcceptedRetroStep = Exclude<RetroStepRequest, { kind: "refused" }>;

const STEP_USAGE =
  "usage: cloud.ts retro schema | stage <pr> <owner/name> <cycle-file> | post <report-file> <cycle-file>";

const STEP_ARGUMENTS = new Map([
  ["schema", 0],
  ["stage", 3],
  ["post", 2],
]);

export const REPO = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;

const isPrNumber = (text: string): boolean =>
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
    else if (!isPrNumber(arg)) return refused(`${arg} is not a PR number`);
    else prs.push(arg);
  }
  const [pr] = prs;
  if (pr === undefined) return refused("no PR number given");
  if (prs.length > 1) return refused(`several PRs given: ${prs.join(" and ")}`);
  if (repos.length > 1) return refused(`several repos given: ${repos.join(" and ")}`);
  if (flags.size > 1) return refused("--post and --dry-run can't be used together");
  return { kind: flags.has("--post") ? "post" : "dry-run", pr: Number(pr), repo: repos[0] ?? null };
}

export function readRetroStep([step = "", ...args]: readonly string[]): RetroStepRequest {
  const refusedWithUsage = (reason: string) => refused(`${reason}\n${STEP_USAGE}`);
  if (!step) return refusedWithUsage("no step given");
  const expected = STEP_ARGUMENTS.get(step);
  if (expected === undefined) return refusedWithUsage(`unknown step: ${step}`);
  if (args.length !== expected) {
    return refusedWithUsage(`${step} takes ${expected} arguments, not ${args.length}`);
  }
  if (args.some((arg) => !arg.trim())) {
    return refusedWithUsage(`${step} was given an empty argument`);
  }
  const [first, second, third] = args as [string, string, string];
  if (step === "schema") return { kind: "schema" };
  if (step === "post") return { kind: "post", reportFile: first, cycleFile: second };
  if (!isPrNumber(first)) return refusedWithUsage(`${first} is not a PR number`);
  if (!REPO.test(second)) return refusedWithUsage(`${second} is not an owner/name`);
  return { kind: "stage", pr: Number(first), repo: second, cycleFile: third };
}
