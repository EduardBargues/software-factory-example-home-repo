import { readFileSync } from "node:fs";
import { messageOf } from "./errors.ts";
import { plainLine } from "./report-core.ts";
import { handOff, publishBeforeHandOff } from "./publish.ts";
import { checkExploreReport } from "./report.ts";
import { exploreJsonSchema } from "./report-shape.ts";
import type { ExploreReport } from "./report.ts";
import type { AcceptedExploreStep } from "./step-request.ts";
import { stageOtherTickets } from "./stage.ts";
import type { ExploreStagingDependencies } from "./stage.ts";
import { ExploreStopped } from "./stopped.ts";

export type ExploreStepDependencies = ExploreStagingDependencies & {
  print: (line: string) => void;
  checkout: string;
  home: string;
};

type Outputs = Record<string, string | boolean>;

export type ExploreStepEnd = { result: "done" | "failed"; outputs: Outputs };

function reportIn(path: string, dependencies: ExploreStepDependencies): ExploreReport {
  let output: string;
  try {
    output = readFileSync(path, "utf8");
  } catch (error) {
    throw new ExploreStopped("failed", `can't read the report file: ${messageOf(error)}`);
  }
  const checked = checkExploreReport(output, dependencies);
  if (checked.kind === "valid") return checked.report;
  throw new ExploreStopped("failed", `invalid report: ${checked.errors.join("; ")}`);
}

async function runStep(
  step: AcceptedExploreStep,
  dependencies: ExploreStepDependencies,
): Promise<Outputs> {
  if (step.kind === "schema") return { "json-schema": exploreJsonSchema };
  const { github } = dependencies;
  const ticket = { repo: step.repo, number: step.ticket };
  if (step.kind === "stage") {
    await stageOtherTickets(ticket, dependencies);
    return {};
  }
  const report = reportIn(step.reportFile, dependencies);
  if (step.kind === "hand-off") {
    await handOff(ticket, report, github);
    return {};
  }
  await publishBeforeHandOff(ticket, report, github);
  const { value } = report.verdict;
  return { verdict: value, outcome: "verdict", detail: value, posted: true };
}

export async function runExploreStep(
  step: AcceptedExploreStep,
  dependencies: ExploreStepDependencies,
): Promise<ExploreStepEnd> {
  try {
    return { result: "done", outputs: await runStep(step, dependencies) };
  } catch (error) {
    if (!(error instanceof ExploreStopped)) throw error;
    const detail = plainLine(error.message);
    dependencies.print(detail);
    return { result: "failed", outputs: { outcome: "failure", detail, posted: error.posted } };
  }
}
