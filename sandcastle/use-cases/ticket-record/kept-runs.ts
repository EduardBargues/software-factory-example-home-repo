import { z } from "zod";
import {
  artifactsOf,
  jobsOf,
  readFromArtifact,
  workflowRunsSince,
} from "../../adapters/github/actions.ts";
import type { Artifact, Job } from "../../adapters/github/actions.ts";
import type { TicketRecord, TicketRecordFailure } from "./ticket-record.ts";

const RUN_ARTIFACT = /^run-([a-z]+)-(\d+)-(\d+-\d+)$/;
const FAILED = ["failure", "timed_out"];

const keptRun = z.object({
  model: z.string(),
  started_at: z.iso.datetime(),
  duration_ms: z.number(),
  outcome: z.string(),
  detail: z.string(),
  cost_usd: z.number().optional(),
  tokens: z
    .object({
      input: z.number(),
      output: z.number(),
      cache_read: z.number(),
      cache_creation: z.number(),
    })
    .optional(),
});

export type KeptRun = z.infer<typeof keptRun> & { id: string };

export type Task = keyof TicketRecord["tasks"];

export class RecordingError extends Error {
  readonly failure: TicketRecordFailure;

  constructor(failure: TicketRecordFailure) {
    super(failure.error);
    this.failure = failure;
  }
}

const agentStarted = ({ steps }: Job, task: Task): boolean =>
  steps.some(({ name, conclusion }) => name.toLowerCase() === task && conclusion !== "skipped");

const hasFailed = (job: Job, task: Task): boolean =>
  FAILED.includes(job.conclusion ?? "") ||
  (job.conclusion === "cancelled" && agentStarted(job, task));

export const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

async function readRun(repo: string, artifact: Artifact): Promise<KeptRun> {
  try {
    const summary: unknown = JSON.parse(await readFromArtifact(repo, artifact, "run-summary.json"));
    return { ...keptRun.parse(summary), id: RUN_ARTIFACT.exec(artifact.name)?.[3] ?? "" };
  } catch (error) {
    const run = artifact.name;
    throw new RecordingError({ reason: "unreadable-run", run, error: messageOf(error) });
  }
}

async function readRuns(repo: string, artifacts: Artifact[]): Promise<KeptRun[]> {
  const runs: KeptRun[] = [];
  for (const artifact of artifacts) runs.push(await readRun(repo, artifact));
  return runs;
}

export async function failedJobsOf(
  repo: string,
  task: Task,
  target: number,
  since: Date,
  github: typeof fetch,
): Promise<{ id: string; started_at: string }[]> {
  const jobName = new RegExp(`(^| / )${task} #${target}$`);
  const runs = await workflowRunsSince(repo, `agent-${task}.yml`, since, github);
  const failed: { id: string; started_at: string }[] = [];
  for (const { id, attempts, conclusion } of runs) {
    if (attempts === 1 && ["success", "skipped"].includes(conclusion ?? "")) continue;
    const jobs = await jobsOf(repo, id, github);
    failed.push(
      ...jobs
        .filter((job) => jobName.test(job.name) && hasFailed(job, task))
        .map(({ attempt, startedAt }) => ({ id: `${id}-${attempt}`, started_at: startedAt })),
    );
  }
  return failed;
}

export async function runsOfTasks(
  repo: string,
  ticket: number,
  pr: number,
  isOfThisPr: (run: { started_at: string }) => boolean,
  github: typeof fetch,
): Promise<{ tasks: Record<Task, KeptRun[]>; expired: Artifact[] }> {
  const artifacts = await artifactsOf(repo, github);
  const expired: Artifact[] = [];
  const runsOf = async (task: Task, target: number): Promise<KeptRun[]> => {
    const ours = artifacts.filter(({ name }) => {
      const [, ofTask, ofTarget] = RUN_ARTIFACT.exec(name) ?? [];
      return ofTask === task && Number(ofTarget) === target;
    });
    expired.push(...ours.filter((artifact) => artifact.expired));
    return readRuns(
      repo,
      ours.filter((artifact) => !artifact.expired),
    );
  };
  const explore = (await runsOf("explore", ticket)).filter(isOfThisPr);
  const implement = (await runsOf("implement", ticket)).filter(isOfThisPr);
  const review = await runsOf("review", pr);
  const retro = await runsOf("retro", pr);
  return { tasks: { explore, implement, review, retro }, expired };
}
