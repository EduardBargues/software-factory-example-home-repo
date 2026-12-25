type Refused = { kind: "refused"; reason: string };

export type RetroRequest = { kind: "dry-run" | "post"; pr: string; repo: string | null } | Refused;

export type RetroReportRequest =
  | { kind: "schema" }
  | { kind: "render"; reportFile: string; bodyFile: string }
  | { kind: "stage"; pr: string; repo: string; originFile: string }
  | { kind: "post"; reportFile: string; originFile: string }
  | Refused;

const USAGE = "Usage: node run-retro.ts <pr-number> [--repo owner/name] [--dry-run | --post]";
const REPORT_USAGE =
  "usage: retro-report-cli.ts schema | render <report-file> <body-file> | stage <pr> <repo> <origin-file> | post <report-file> <origin-file>";

const PR_NUMBER = /^[1-9]\d*$/;
const REPO = /^\w[\w.-]*\/[\w.-]+$/;

const refused = (reason: string): Refused => ({ kind: "refused", reason });

export function parseRetroRequest(args: readonly string[]): RetroRequest {
  const modes = new Set<string>();
  const repos: string[] = [];
  const prs: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? "";
    if (a === "--dry-run" || a === "--post") modes.add(a);
    else if (a === "--repo") {
      const repo = args[++i] ?? "";
      if (!REPO.test(repo)) return refused("--repo needs owner/name");
      repos.push(repo);
    } else if (PR_NUMBER.test(a)) prs.push(a);
    else return refused(`Unknown argument: ${a}`);
  }
  const [pr, ...morePrs] = prs;
  const [repo = null, ...moreRepos] = repos;
  if (pr === undefined) return refused(USAGE);
  if (morePrs.length > 0) return refused(`Name one PR, not several: ${prs.join(", ")}`);
  if (moreRepos.length > 0) return refused(`Name one repo, not several: ${repos.join(", ")}`);
  if (modes.size > 1) return refused("Choose --dry-run or --post, not both");
  return { kind: modes.has("--post") ? "post" : "dry-run", pr, repo };
}

export function parseRetroReportRequest(args: readonly string[]): RetroReportRequest {
  const [kind, a, b, c] = args;
  if (args.includes("")) return refused(REPORT_USAGE);
  if (kind === "schema" && args.length === 1) return { kind };
  if (a !== undefined && b !== undefined) {
    if (kind === "render" && args.length === 3) return { kind, reportFile: a, bodyFile: b };
    if (kind === "post" && args.length === 3) return { kind, reportFile: a, originFile: b };
    if (kind === "stage" && c !== undefined && args.length === 4) {
      if (PR_NUMBER.test(a) && REPO.test(b)) return { kind, pr: a, repo: b, originFile: c };
    }
  }
  return refused(REPORT_USAGE);
}
