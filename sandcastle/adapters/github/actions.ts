import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gh, octokitThrowingGithubErrors, ownerAndName } from "./client.ts";

export type Artifact = { name: string; runId: number; expired: boolean };

export type WorkflowRun = { id: number; attempts: number; conclusion: string | null };

export type Job = {
  name: string;
  attempt: number;
  conclusion: string | null;
  startedAt: string;
  steps: { name: string; conclusion: string | null }[];
};

export async function artifactsOf(
  repo: string,
  fetch: typeof globalThis.fetch,
): Promise<Artifact[]> {
  const octokit = octokitThrowingGithubErrors(fetch);
  const artifacts = await octokit.paginate(octokit.rest.actions.listArtifactsForRepo, {
    ...ownerAndName(repo),
    per_page: 100,
  });
  return artifacts.flatMap(({ name, expired, workflow_run }) =>
    workflow_run?.id ? [{ name, expired, runId: workflow_run.id }] : [],
  );
}

export async function workflowRunsSince(
  repo: string,
  workflow: string,
  since: Date,
  fetch: typeof globalThis.fetch,
): Promise<WorkflowRun[]> {
  const octokit = octokitThrowingGithubErrors(fetch);
  return octokit.paginate(
    octokit.rest.actions.listWorkflowRuns,
    { ...ownerAndName(repo), workflow_id: workflow, per_page: 100 },
    ({ data }, done) => {
      const recent = data.filter(({ created_at }) => Date.parse(created_at) >= since.getTime());
      if (recent.length < data.length) done();
      return recent.map(({ id, run_attempt, conclusion }) => ({
        id,
        attempts: run_attempt ?? 1,
        conclusion,
      }));
    },
  );
}

export async function jobsOf(
  repo: string,
  runId: number,
  fetch: typeof globalThis.fetch,
): Promise<Job[]> {
  const octokit = octokitThrowingGithubErrors(fetch);
  const jobs = await octokit.paginate(octokit.rest.actions.listJobsForWorkflowRun, {
    ...ownerAndName(repo),
    run_id: runId,
    filter: "all",
    per_page: 100,
  });
  return jobs.map(({ name, run_attempt, conclusion, started_at, steps }) => ({
    name,
    attempt: run_attempt ?? 1,
    conclusion,
    startedAt: started_at,
    steps: (steps ?? []).map((step) => ({ name: step.name, conclusion: step.conclusion })),
  }));
}

export async function readFromArtifact(
  repo: string,
  { name, runId }: Artifact,
  file: string,
): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "artifact-"));
  try {
    await gh("gh", ["run", "download", String(runId), "-R", repo, "-n", name, "-D", folder]);
    return await readFile(join(folder, file), "utf8");
  } finally {
    await rm(folder, { recursive: true });
  }
}
