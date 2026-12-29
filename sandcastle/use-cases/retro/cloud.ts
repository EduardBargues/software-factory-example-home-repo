import { readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { messageOf } from "../../errors.ts";
import { plainLine, zodErrors } from "../../report-core.ts";
import { fileRetroReport } from "./file.ts";
import type { RetroFilingResult } from "./file.ts";
import { checkRetroReport, retroJsonSchema } from "./report.ts";
import type { RetroCheckDependencies } from "./report.ts";
import { REPO } from "./request.ts";
import type { AcceptedRetroStep } from "./request.ts";
import { stageRetro } from "./stage.ts";
import type { RetroStagingDependencies, StagedRetroCycle } from "./stage.ts";

export type RetroStepDependencies = RetroStagingDependencies &
  RetroCheckDependencies & { print: (line: string) => void };

export type RetroStepEnd = {
  result: "done" | "failed";
  outputs: Record<string, string | boolean>;
};

type StepOf<Kind extends AcceptedRetroStep["kind"]> = Extract<AcceptedRetroStep, { kind: Kind }>;

const issueNumber = z.number().int().positive();

const cycleShape: z.ZodType<StagedRetroCycle> = z.object({
  repo: z.string().regex(REPO, "must be owner/name"),
  ticket: z.object({ number: issueNumber, title: z.string() }),
  pr: z.object({
    number: issueNumber,
    title: z.string(),
    url: z.string(),
    outcome: z.enum(["merged", "closed"]),
  }),
  keptCloudRuns: z.array(
    z.object({ artifactName: z.string(), workflowRunUrl: z.string(), artifactUrl: z.string() }),
  ),
  localRunSummaryFiles: z.array(z.string()),
  missingRuns: z.array(
    z.object({
      task: z.enum(["explore", "implement", "review"]),
      reason: z.enum(["none-kept", "expired", "still-running"]),
    }),
  ),
  prDiff: z.enum(["staged", "too-large"]),
});

class UnusableFile extends Error {}

function textOf(name: "cycle" | "report", path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    throw new UnusableFile(`can't read the ${name} file: ${messageOf(error)}`);
  }
}

function cycleIn(path: string): StagedRetroCycle {
  const text = textOf("cycle", path);
  const malformed = (reason: string): UnusableFile =>
    new UnusableFile(`the cycle file is malformed: ${reason}`);
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch (error) {
    throw malformed(messageOf(error));
  }
  const { data, error } = cycleShape.safeParse(answer);
  if (error) throw malformed(zodErrors(error).join("; "));
  return data;
}

async function stage(
  { pr, repo, cycleFile }: StepOf<"stage">,
  dependencies: RetroStepDependencies,
): Promise<RetroStepEnd> {
  const staging = await stageRetro({ repo, pr, willPost: true }, dependencies);
  if (staging.kind !== "staged") {
    dependencies.print(`the retro stopped before its agent ran: ${staging.reason}`);
    return { result: "failed", outputs: {} };
  }
  writeFileSync(cycleFile, `${JSON.stringify(staging.cycle)}\n`);
  return { result: "done", outputs: { "origin-file": cycleFile } };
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
    case "stage":
      return stage(step, dependencies);
    case "post":
      return post(step, dependencies);
  }
}
