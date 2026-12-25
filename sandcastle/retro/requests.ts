type Refused = { kind: "refused"; reason: string };

export type RetroRequest = { kind: "dry-run" | "post"; pr: string; repo: string | null } | Refused;

export type RetroReportRequest =
  | { kind: "schema" }
  | { kind: "render"; reportFile: string; bodyFile: string }
  | { kind: "stage"; pr: string; repo: string; originFile: string }
  | { kind: "post"; reportFile: string; originFile: string }
  | Refused;

const REPORT_USAGE =
  "usage: retro-report-cli.ts schema | render <report-file> <body-file> | stage <pr> <repo> <origin-file> | post <report-file> <origin-file>";

export function parseRetroRequest(args: readonly string[]): RetroRequest {
  let kind: "dry-run" | "post" = "dry-run";
  let repo: string | null = null;
  let pr: string | null = null;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--dry-run") continue;
    if (a === "--post") kind = "post";
    else if (a === "--repo") repo = args[++i] ?? null;
    else if (a !== undefined && /^\d+$/.test(a)) pr = a;
    else return { kind: "refused", reason: `Unknown argument: ${a}` };
  }
  return pr
    ? { kind, pr, repo }
    : {
        kind: "refused",
        reason: "Usage: node run-retro.ts <pr-number> [--repo owner/name] [--post]",
      };
}

export function parseRetroReportRequest(args: readonly string[]): RetroReportRequest {
  const [kind, a, b, c, ...rest] = args;
  if (kind === "schema") return { kind };
  if (a !== undefined && b !== undefined && rest.length === 0) {
    if (kind === "render" && c === undefined) return { kind, reportFile: a, bodyFile: b };
    if (kind === "post" && c === undefined) return { kind, reportFile: a, originFile: b };
    if (kind === "stage" && c !== undefined) return { kind, pr: a, repo: b, originFile: c };
  }
  return { kind: "refused", reason: REPORT_USAGE };
}
