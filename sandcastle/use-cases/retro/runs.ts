import type { Artifact, WorkflowRun } from "../../adapters/github/actions.ts";

const TARGET_KIND = {
  explore: "issue",
  implement: "issue",
  review: "pr",
} as const satisfies Record<string, "issue" | "pr">;

type CycleTask = keyof typeof TARGET_KIND;

const CYCLE_TASKS: readonly CycleTask[] = ["explore", "implement", "review"];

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

function cycleTargets(ticket: number, pr: number | null): { task: CycleTask; prefix: string }[] {
  const tasks = pr === null ? CYCLE_TASKS.filter((task) => task === "explore") : CYCLE_TASKS;
  return tasks.map((task) => {
    const target = TARGET_KIND[task] === "pr" ? pr : ticket;
    return { task, prefix: `run-${task}-${target}-` };
  });
}

const RUN_AND_ATTEMPT = /^\d+-\d+$/;

export function runsOfCycle(
  { ticket, pr }: { ticket: number; pr: number | null },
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
