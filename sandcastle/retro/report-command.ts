import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Gh } from "../gh.ts";
import { stageRetro, viewPr } from "../retro-stage.ts";
import { postRetro } from "./post.ts";
import type { RetroOrigin } from "./post.ts";
import { buildRetroReport, retroJsonSchema } from "./report.ts";

const USAGE =
  "usage: retro-report-cli.ts schema | render <report-file> <body-file> | stage <pr> <repo> <origin-file> | post <report-file> <origin-file>";

type Deps = { gh: Gh; root: string; home: string };

function validated(reportFile: string, { root, home }: Deps) {
  const result = buildRetroReport(readFileSync(reportFile, "utf8"), {
    repoRoot: resolve(root),
    home,
  });
  if (result.ok) return result;
  console.error("the retro report is INVALID:");
  for (const e of result.errors) console.error(`  - ${e}`);
  return null;
}

function render(reportFile: string, bodyFile: string, deps: Deps): number {
  const report = validated(reportFile, deps);
  if (!report) return 1;
  writeFileSync(bodyFile, `${report.body}\n`, "utf8");
  console.log(`${report.proposals.length}`);
  return 0;
}

function stage(pr: string, repo: string, originFile: string, { gh, root }: Deps): number {
  const origin = stageRetro(gh, viewPr(gh, pr, repo), {
    stageDir: join(root, ".factory", "retro"),
    logsDir: join(root, ".sandcastle", "logs"),
  });
  writeFileSync(originFile, `${JSON.stringify(origin)}\n`, "utf8");
  return 0;
}

function post(reportFile: string, originFile: string, deps: Deps): number {
  const report = validated(reportFile, deps);
  if (!report) return 1;
  const origin = JSON.parse(readFileSync(originFile, "utf8")) as RetroOrigin;
  const { summary, proposals } = report;
  const posted = postRetro({ origin, summary, proposals }, deps.gh);
  console.error(
    `filed ${posted.ticket.url} with ${posted.subIssues.length} sub-issues, ${posted.recurred.length} seen before`,
  );
  console.log(posted.ticket.url);
  return 0;
}

export function retroReport(args: readonly string[], deps: Deps): number {
  const [command, a, b, c, ...rest] = args;
  if (command === "schema") {
    console.log(retroJsonSchema);
    return 0;
  }
  if (a !== undefined && b !== undefined && rest.length === 0) {
    if (command === "render" && c === undefined) return render(a, b, deps);
    if (command === "post" && c === undefined) return post(a, b, deps);
    if (command === "stage" && c !== undefined) return stage(a, b, c, deps);
  }
  console.error(USAGE);
  return 2;
}
