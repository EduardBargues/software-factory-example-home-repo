import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import {
  GithubError,
  firstLineOf,
  gh,
  isRetryable,
  octokitReading,
  octokitThrowingGithubErrors,
  ownerAndName,
  parsed,
  readUntilAnswered,
  undefinedWhenNotFound,
} from "./client.ts";

export type Artifact = { id: number; name: string; runId: number; expired: boolean };

export type WorkflowRun = {
  id: number;
  attempts: number;
  conclusion: string | null;
  createdAt: string;
};

export type Job = {
  name: string;
  attempt: number;
  conclusion: string | null;
  startedAt: string;
  steps: { name: string; conclusion: string | null }[];
};

const listedArtifacts = z.array(
  z.object({
    id: z.number(),
    name: z.string(),
    expired: z.boolean(),
    workflow_run: z.object({ id: z.number().optional() }).nullish(),
  }),
);

export async function artifactsOf(
  repo: string,
  fetch: typeof globalThis.fetch,
): Promise<Artifact[]> {
  const octokit = octokitReading(fetch);
  const listed: unknown = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.actions.listArtifactsForRepo, {
      ...ownerAndName(repo),
      per_page: 100,
    }),
  );
  const artifacts = parsed(listedArtifacts, listed).flatMap(
    ({ id, name, expired, workflow_run }) =>
      workflow_run?.id ? [{ id, name, expired, runId: workflow_run.id }] : [],
  );
  return [...new Map(artifacts.map((artifact) => [artifact.id, artifact])).values()];
}

const listedRun = z.object({
  id: z.number(),
  run_attempt: z.number().optional(),
  conclusion: z.string().nullable(),
  created_at: z.string(),
});

const workflowRunFrom = (listed: z.infer<typeof listedRun>): WorkflowRun => ({
  id: listed.id,
  attempts: listed.run_attempt ?? 1,
  conclusion: listed.conclusion,
  createdAt: listed.created_at,
});

export async function workflowRunsOn(
  { repo, branch }: { repo: string; branch: string },
  workflow: string,
  fetch: typeof globalThis.fetch,
): Promise<WorkflowRun[] | undefined> {
  const octokit = octokitReading(fetch);
  const listed: unknown = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.actions.listWorkflowRuns, {
      ...ownerAndName(repo),
      workflow_id: workflow,
      branch,
      per_page: 100,
    }),
  ).catch(undefinedWhenNotFound);
  return listed === undefined ? undefined : parsed(z.array(listedRun), listed).map(workflowRunFrom);
}

export type CommitRun = { id: number; workflow: string; finished: boolean };

const listedCommitRuns = z.array(
  z.object({ id: z.number(), path: z.string(), status: z.string().nullable() }),
);

export async function runsOfCommit(
  repo: string,
  commit: string,
  fetch: typeof globalThis.fetch,
): Promise<CommitRun[]> {
  const octokit = octokitReading(fetch);
  const listed: unknown = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.actions.listWorkflowRunsForRepo, {
      ...ownerAndName(repo),
      head_sha: commit,
      per_page: 100,
    }),
  );
  return parsed(listedCommitRuns, listed).map(({ id, path, status }) => ({
    id,
    workflow: path,
    finished: status === "completed",
  }));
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
      // Stryker disable next-line MethodExpression,ConditionalExpression,EqualityOperator: the record keeps only jobs started since then, so this cutoff only saves requests
      const recent = data.filter(({ created_at }) => Date.parse(created_at) >= since.getTime());
      // Stryker disable next-line ConditionalExpression,CallExpression: stopping at the first older run only saves requests
      if (recent.length < data.length) done();
      return recent.map(workflowRunFrom);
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

type GhFailure = Error & { stderr: string };

const downloadErrorOf = (error: GhFailure, name: string): GithubError => {
  const reason = firstLineOf(error.stderr || error).replace(`error downloading ${name}: `, "");
  if (isRetryable(error)) return new GithubError(undefined, reason, { outcome: "unknown", reason });
  return new GithubError(undefined, reason);
};

export async function downloadArtifact(
  repo: string,
  { name, runId }: Artifact,
  folder: string,
): Promise<void> {
  await readUntilAnswered(async () => {
    await rm(folder, { recursive: true, force: true });
    try {
      await gh("gh", ["run", "download", String(runId), "-R", repo, "-n", name, "-D", folder]);
    } catch (error) {
      throw downloadErrorOf(error as GhFailure, name);
    }
  });
}

export async function readFromArtifact(
  repo: string,
  artifact: Artifact,
  file: string,
): Promise<string> {
  // Stryker disable next-line StringLiteral: the folder's name is never read
  const folder = await mkdtemp(join(tmpdir(), "artifact-"));
  try {
    await downloadArtifact(repo, artifact, folder);
    // Stryker disable next-line StringLiteral: every caller parses it as JSON, which reads a Buffer the same
    return await readFile(join(folder, file), "utf8");
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

export type CheckRun = { id: number; name: string; finished: boolean; conclusion: string | null };

const listedCheckRuns = z.array(
  z.object({
    id: z.number(),
    name: z.string(),
    status: z.string(),
    conclusion: z.string().nullable(),
  }),
);

export async function checkRunsOf(
  repo: string,
  commit: string,
  fetch: typeof globalThis.fetch,
): Promise<CheckRun[]> {
  const octokit = octokitReading(fetch);
  const listed: unknown = await readUntilAnswered(() =>
    octokit.paginate(octokit.rest.checks.listForRef, {
      ...ownerAndName(repo),
      ref: commit,
      per_page: 100,
    }),
  );
  return parsed(listedCheckRuns, listed).map(({ id, name, status, conclusion }) => ({
    id,
    name,
    finished: status === "completed",
    conclusion,
  }));
}
