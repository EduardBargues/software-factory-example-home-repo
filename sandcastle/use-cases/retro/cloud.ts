import { writeFileSync } from "node:fs";
import { closeTicketPr } from "./close.ts";
import { plainLine } from "./report-core.ts";
import { fileRetroReport } from "./file.ts";
import type { RetroFilingResult } from "./file.ts";
import { checkRetroReport, retroJsonSchema } from "./report.ts";
import type { RetroCheckDependencies } from "./report.ts";
import type { AcceptedRetroStep } from "./step-request.ts";
import { stageRetro } from "./stage.ts";
import type { RetroStagingDependencies } from "./stage.ts";
import type { RetroStagingRequest } from "./stage.ts";
import { UnusableFile, cycleIn, exploreReportIn, textOf } from "./step-files.ts";

export type RetroStepDependencies = RetroStagingDependencies &
  RetroCheckDependencies & { print: (line: string) => void; runUrl: string };

export type RetroStepEnd = {
  result: "done" | "failed";
  outputs: Record<string, string | boolean>;
};

type StepOf<Kind extends AcceptedRetroStep["kind"]> = Extract<AcceptedRetroStep, { kind: Kind }>;

async function stage(
  request: RetroStagingRequest,
  cycleFile: string,
  dependencies: RetroStepDependencies,
): Promise<RetroStepEnd> {
  const staging = await stageRetro(request, dependencies);
  if (staging.kind !== "staged") return stopped(staging.reason, dependencies);
  writeFileSync(cycleFile, `${JSON.stringify(staging.cycle)}\n`);
  return { result: "done", outputs: { "origin-file": cycleFile } };
}

function stopped(reason: string, { print }: RetroStepDependencies): RetroStepEnd {
  print(`the retro stopped before its agent ran: ${reason}`);
  return { result: "failed", outputs: {} };
}

async function stageExplore(
  { ticket, repo, reportFile, cycleFile }: StepOf<"stage-explore">,
  dependencies: RetroStepDependencies,
): Promise<RetroStepEnd> {
  const { runUrl } = dependencies;
  if (!runUrl) return stopped("no workflow run names the explore run", dependencies);
  try {
    const report = exploreReportIn(reportFile);
    const request = { kind: "explore", repo, ticket, report, runUrl, willPost: true } as const;
    return await stage(request, cycleFile, dependencies);
  } catch (error) {
    if (error instanceof UnusableFile) return stopped(error.message, dependencies);
    throw error;
  }
}

const notFiled = (reason: string): RetroFilingResult => ({
  kind: "not-filed",
  maybePosted: null,
  reason,
  runEnd: { outcome: "failure", detail: plainLine(reason), posted: false },
});

async function fileFrom(
  { reportFile, cycleFile }: StepOf<"post">,
  { github, checkout, home }: RetroStepDependencies,
): Promise<RetroFilingResult> {
  try {
    const cycle = cycleIn(cycleFile);
    const output = textOf("report", reportFile);
    const report = checkRetroReport({ output, repo: cycle.repo }, { checkout, home });
    if (report.kind === "invalid") {
      return notFiled(`invalid report: ${report.errors.join("; ")}`);
    }
    const { summary, proposals: ranked } = report;
    return await fileRetroReport({ cycle, summary, ranked }, { github });
  } catch (error) {
    if (error instanceof UnusableFile) return notFiled(error.message);
    throw error;
  }
}

async function post(
  step: StepOf<"post">,
  dependencies: RetroStepDependencies,
): Promise<RetroStepEnd> {
  const filing = await fileFrom(step, dependencies);
  dependencies.print(filing.runEnd.detail);
  return {
    result: filing.kind === "filed" ? "done" : "failed",
    outputs: {
      ...filing.runEnd,
      "ticket-url": filing.kind === "not-filed" ? "" : filing.ticket.url,
    },
  };
}

export async function runRetroStep(
  step: AcceptedRetroStep,
  dependencies: RetroStepDependencies,
): Promise<RetroStepEnd> {
  switch (step.kind) {
    case "schema":
      return { result: "done", outputs: { "json-schema": retroJsonSchema } };
    case "stage": {
      const { pr, repo, cycleFile } = step;
      return stage({ kind: "pr", repo, pr, willPost: true }, cycleFile, dependencies);
    }
    case "stage-explore":
      return stageExplore(step, dependencies);
    case "post":
      return post(step, dependencies);
    case "close": {
      const outputs = await closeTicketPr(
        { repo: step.repo, number: step.pr },
        dependencies.github,
      );
      return { result: "done", outputs };
    }
  }
}
