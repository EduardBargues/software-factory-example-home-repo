import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Gh } from "../gh.ts";
import { STAGE_DIR, stageRetro, viewPr } from "../retro-stage.ts";
import { filedLine, postRetro } from "./post.ts";
import type { RetroOrigin } from "./post.ts";
import { buildRetroReport, retroJsonSchema } from "./report.ts";
import type { RetroReportRequest } from "./requests.ts";

type Command<K> = Extract<RetroReportRequest, { kind: K }>;

export type RetroReportDeps = { gh: Gh; root: string; home: string };

type Validating = Pick<RetroReportDeps, "root" | "home">;
type Staging = Pick<RetroReportDeps, "gh" | "root">;

function validated(reportFile: string, { root, home }: Validating) {
  const result = buildRetroReport(readFileSync(reportFile, "utf8"), {
    repoRoot: resolve(root),
    home,
  });
  if (result.ok) return result;
  console.error("the retro report is INVALID:");
  for (const e of result.errors) console.error(`  - ${e}`);
  return null;
}

function render({ reportFile, bodyFile }: Command<"render">, deps: Validating): number {
  const report = validated(reportFile, deps);
  if (!report) return 1;
  writeFileSync(bodyFile, `${report.body}\n`, "utf8");
  console.log(`${report.proposals.length}`);
  return 0;
}

function stage({ pr, repo, originFile }: Command<"stage">, { gh, root }: Staging): number {
  const origin = stageRetro(gh, viewPr(gh, pr, repo), {
    stageDir: join(root, STAGE_DIR),
    logsDir: join(root, ".sandcastle", "logs"),
  });
  writeFileSync(originFile, `${JSON.stringify(origin)}\n`, "utf8");
  return 0;
}

function post({ reportFile, originFile }: Command<"post">, deps: RetroReportDeps): number {
  const report = validated(reportFile, deps);
  if (!report) return 1;
  const origin = JSON.parse(readFileSync(originFile, "utf8")) as RetroOrigin;
  const { summary, proposals } = report;
  const posted = postRetro({ origin, summary, proposals }, deps.gh);
  console.error(filedLine(posted));
  console.log(posted.ticket.url);
  return 0;
}

export function runRetroReport(request: RetroReportRequest, deps: RetroReportDeps): number {
  switch (request.kind) {
    case "schema":
      console.log(retroJsonSchema);
      return 0;
    case "render":
      return render(request, deps);
    case "stage":
      return stage(request, deps);
    case "post":
      return post(request, deps);
    case "refused":
      console.error(request.reason);
      return 2;
  }
}
