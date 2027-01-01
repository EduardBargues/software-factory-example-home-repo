import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { artifactsOf, downloadArtifact, workflowRunsOn } from "../../adapters/github/actions.ts";
import type { Artifact, WorkflowRun } from "../../adapters/github/actions.ts";
import { renderRunsIndex } from "./cycle-files.ts";
import { describeMissing } from "./proposals.ts";
import { transcriptOf } from "./run-summary.ts";
import { runsOfCycle } from "./runs.ts";
import type { CycleRuns } from "./runs.ts";
import type { RetroOrigin, RetroStagingDependencies, StagedRetroCycle } from "./stage.ts";
import { reading, refuse } from "./stopping.ts";

const REVIEW_WORKFLOW = "agent-review.yml";

type ReviewedBranch = { branch: string; closedAt: string };

async function reviewRunsOf(
  repo: string,
  { branch, closedAt }: ReviewedBranch,
  github: typeof fetch,
): Promise<WorkflowRun[]> {
  const runs =
    (await reading("the review runs", workflowRunsOn({ repo, branch }, REVIEW_WORKFLOW, github))) ??
    [];
  return runs.filter(({ createdAt }) => Date.parse(createdAt) <= Date.parse(closedAt));
}

export async function findRuns(
  { repo, ticket, pr }: { repo: string; ticket: number; pr: number | null },
  reviewed: ReviewedBranch | null,
  { github, localRunsFolder }: RetroStagingDependencies,
): Promise<CycleRuns> {
  const reviewRuns = reviewed ? await reviewRunsOf(repo, reviewed, github) : [];
  const artifacts = await reading("the kept runs", artifactsOf(repo, github));
  const localRunsFolderFileNames = existsSync(localRunsFolder) ? readdirSync(localRunsFolder) : [];
  const runs = runsOfCycle({ ticket, pr }, { artifacts, reviewRuns, localRunsFolderFileNames });
  if (runs.keptArtifacts.length + runs.localRunSummaryFiles.length > 0) return runs;
  const missing = runs.missingRuns.map(describeMissing).join(", ");
  const cycle = pr === null ? `ticket #${ticket}'s explore` : `PR #${pr}'s cycle`;
  return refuse(`${cycle} has no kept run, in the cloud or locally: ${missing}`);
}

async function writeRuns(
  repo: string,
  { keptArtifacts, localRunSummaryFiles, missingRuns }: CycleRuns,
  { localRunsFolder, unfinishedFolder }: { localRunsFolder: string; unfinishedFolder: string },
): Promise<void> {
  const localFolder = join(unfinishedFolder, "runs", "local");
  mkdirSync(localFolder, { recursive: true });
  for (const artifact of keptArtifacts) {
    const folder = join(unfinishedFolder, "runs", artifact.name);
    await reading(artifact.name, downloadArtifact(repo, artifact, folder));
  }
  const local = localRunSummaryFiles.map((summary) => {
    const transcript = transcriptOf(summary);
    return {
      summary,
      transcript: existsSync(join(localRunsFolder, transcript)) ? transcript : null,
    };
  });
  const localFiles = local.flatMap(({ summary, transcript }) =>
    transcript ? [summary, transcript] : [summary],
  );
  for (const file of localFiles) cpSync(join(localRunsFolder, file), join(localFolder, file));
  const missing = missingRuns.map(describeMissing);
  writeFileSync(
    join(unfinishedFolder, "runs.md"),
    renderRunsIndex({ kept: keptArtifacts, local, missing }),
  );
}

const keptCloudRun = (repo: string, { id, name, runId }: Artifact) => {
  const workflowRunUrl = `https://github.com/${repo}/actions/runs/${runId}`;
  return { artifactName: name, workflowRunUrl, artifactUrl: `${workflowRunUrl}/artifacts/${id}` };
};

export async function writeStagedFiles(
  repo: string,
  { files, runs }: { files: Record<string, string>; runs: CycleRuns },
  { stagedFilesFolder, localRunsFolder }: RetroStagingDependencies,
): Promise<void> {
  const unfinishedFolder = mkdtempSync(join(tmpdir(), "retro-cycle-"));
  try {
    for (const [name, text] of Object.entries(files)) {
      writeFileSync(join(unfinishedFolder, name), text);
    }
    await writeRuns(repo, runs, { localRunsFolder, unfinishedFolder });
    cpSync(unfinishedFolder, stagedFilesFolder, { recursive: true });
  } finally {
    rmSync(unfinishedFolder, { recursive: true });
  }
}

export const cycleOf = (
  repo: string,
  ticket: { number: number; title: string },
  origin: RetroOrigin,
  runs: CycleRuns,
): StagedRetroCycle => ({
  repo,
  ticket: { number: ticket.number, title: ticket.title },
  origin,
  keptCloudRuns: runs.keptArtifacts.map((artifact) => keptCloudRun(repo, artifact)),
  localRunSummaryFiles: runs.localRunSummaryFiles,
  missingRuns: runs.missingRuns,
});
