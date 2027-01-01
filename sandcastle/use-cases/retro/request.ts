export type RetroRequest =
  | { kind: "dry-run" | "post"; pr: number; repo: string | null }
  | { kind: "refused"; reason: string };

export { readRetroStep } from "./step-request.ts";
export type { AcceptedRetroStep, RetroStepRequest } from "./step-request.ts";

export const REPO = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;

export const isPrNumber = (text: string): boolean =>
  /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text));

export const refused = (reason: string): { kind: "refused"; reason: string } => ({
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
