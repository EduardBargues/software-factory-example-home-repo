import type { Artifact, WorkflowRun } from "../../adapters/github/actions.ts";
import { cycleTargets } from "./cycle-files.ts";
import type { CycleTask } from "./cycle-files.ts";

export type MissingRun = {
  task: CycleTask;
  reason: "none-kept" | "expired" | "still-running";
};

type RunsFound = {
  artifacts: Artifact[];
  reviewRuns: WorkflowRun[];
  localRunsFolderFileNames: string[];
};

export type CycleRuns = {
  keptArtifacts: Artifact[];
  localRunSummaryFiles: string[];
  missingRuns: MissingRun[];
};

const WHY_MISSING: Record<MissingRun["reason"], string> = {
  "none-kept": "no run was kept",
  expired: "a kept run expired",
  "still-running": "still running",
};

export const describeMissing = ({ task, reason }: MissingRun): string =>
  `${task}: ${WHY_MISSING[reason]}`;

const RUN_AND_ATTEMPT = /^\d+-\d+$/;

export function runsOfCycle(
  { ticket, pr }: { ticket: number; pr: number },
  { artifacts, reviewRuns, localRunsFolderFileNames }: RunsFound,
): CycleRuns {
  const runs = cycleTargets(ticket, pr).map(({ task, prefix }) => {
    const ofTask = artifacts.filter(
      ({ name }) => name.startsWith(prefix) && RUN_AND_ATTEMPT.test(name.slice(prefix.length)),
    );
    const local = localRunsFolderFileNames.filter(
      (name) => name.startsWith(prefix) && name.endsWith(".json"),
    );
    const isStillRunning =
      task === "review" &&
      reviewRuns.some(
        ({ id, attempts, conclusion }) =>
          conclusion === null && !ofTask.some(({ name }) => name === `${prefix}${id}-${attempts}`),
      );
    const missing: MissingRun[] = [];
    if (ofTask.some(({ expired }) => expired)) missing.push({ task, reason: "expired" });
    if (isStillRunning) missing.push({ task, reason: "still-running" });
    if (ofTask.length === 0 && local.length === 0 && !isStillRunning) {
      missing.push({ task, reason: "none-kept" });
    }
    return { kept: ofTask.filter(({ expired }) => !expired), local, missing };
  });
  return {
    keptArtifacts: runs
      .flatMap(({ kept }) => kept)
      .toSorted((a, b) => a.runId - b.runId || a.id - b.id),
    localRunSummaryFiles: runs.flatMap(({ local }) => local.toSorted()),
    missingRuns: runs.flatMap(({ missing }) => missing),
  };
}
