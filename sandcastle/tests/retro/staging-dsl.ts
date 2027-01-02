import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { stageRetro } from "../../interface.ts";
import type { RetroStaging } from "../../interface.ts";
import { fakeGh } from "../fakes/gh.ts";
import { newCycle } from "../fakes/github-cycle.ts";
import type { FakeRepo } from "../fakes/github-repo.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeGithub, FakeIssue } from "../fakes/github.ts";

export { at, commented, committed, newTicket, reviewComment } from "../fakes/github-cycle.ts";

type Files = Record<string, string>;

type Task = "explore" | "implement" | "review";

type KeptRun = FakeRepo["artifacts"][number] & { files?: Files };

type Asked = {
  repo?: string;
  pr?: number;
  willPost?: boolean;
  failures?: FakeGithub["failures"];
  stageHolds?: Files;
  stagedFolderUnwritable?: boolean;
};

const AGENT_FILES: Files = { "run-summary.json": "{}", "transcript.jsonl": "{}\n" };

export const keptRun = (
  name: `run-${string}`,
  { expired = false, files = AGENT_FILES }: { expired?: boolean; files?: Files } = {},
): KeptRun => {
  const runId = Number(name.split("-").at(-2));
  return { id: runId * 10, name, runId, expired, files };
};

export const reviewRun = (
  id: number,
  conclusion: "success" | null,
  { branch = "agent/implement/issue-7", attempt = 1, createdAt = "2026-12-23T14:00:00Z" } = {},
): FakeRepo["workflowRuns"][number] => ({
  id,
  workflow: "agent-review.yml",
  branch,
  createdAt,
  conclusion,
  jobs: [{ name: "review", attempt, conclusion, startedAt: "2026-12-23T14:00:00Z", steps: [] }],
});

export const newStagedCycle = () => ({
  ...newCycle(),
  keptRuns: [
    keptRun("run-explore-7-501-1"),
    keptRun("run-implement-7-502-1"),
    keptRun("run-review-9-503-1"),
  ],
  workflows: ["agent-review.yml"],
  reviewRuns: [reviewRun(503, "success")],
  issues: [] as FakeIssue[],
  localRuns: undefined as Files | undefined,
  downloadFailures: [] as { message: string; halfWrittenFile?: string }[],
});

export type Cycle = ReturnType<typeof newStagedCycle>;

export const retroTicketOf = (pr: number, over: Partial<FakeIssue> = {}): FakeIssue =>
  newIssue({
    repo: "acme/shop",
    number: 100,
    title: 'Retro: #7 "Poll skips closed issues"',
    labels: ["retro", "impact:medium"],
    body: `## Origin\n\n- PR: https://github.com/acme/shop/pull/${pr} (merged)\n- Kept runs:\n  - none`,
    ...over,
  });

export const missing = (task: Task, reason: string): object => ({ task, reason });

const write = (folder: string, files: Files): void => {
  mkdirSync(folder, { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
};

export const filesIn = (folder: string): Files | undefined =>
  existsSync(folder)
    ? Object.fromEntries(
        readdirSync(folder, { recursive: true, withFileTypes: true })
          .filter((entry) => entry.isFile())
          .map(({ parentPath, name }) => join(parentPath, name))
          .map((path) => [relative(folder, path), readFileSync(path, "utf8")]),
      )
    : undefined;

export function prepare(
  t: TestContext,
  cycle: Cycle,
  answers: Parameters<typeof fakeGithub>[1] = ["GET issues"],
) {
  const { keptRuns, workflows, reviewRuns, localRuns } = cycle;
  const repository = {
    pulls: [],
    branches: {},
    artifacts: keptRuns,
    workflows,
    workflowRuns: reviewRuns,
  };
  const github = fakeGithub(t, answers, { cycle, repository });
  github.issues = cycle.issues;
  const gh = fakeGh(t, cycle.repo);
  for (const { runId: id, name: artifact, files, expired } of keptRuns) {
    if (files && !expired && id !== undefined) gh.keep({ id, artifact, files });
  }
  for (const { message, halfWrittenFile } of cycle.downloadFailures)
    gh.failNext(message, halfWrittenFile);
  const root = mkdtempSync(join(tmpdir(), "retro-staging-"));
  t.after(() => rmSync(root, { recursive: true }));
  const stagedFilesFolder = join(root, ".factory", "retro");
  const localRunsFolder = join(root, ".sandcastle", "logs");
  if (localRuns) write(localRunsFolder, localRuns);
  return { github, root, stagedFilesFolder, localRunsFolder };
}

export async function stage(
  t: TestContext,
  change: (cycle: Cycle) => void = () => {},
  {
    repo = "acme/shop",
    pr = 9,
    willPost = false,
    failures = [],
    stageHolds,
    stagedFolderUnwritable,
  }: Asked = {},
): Promise<{ staging: RetroStaging; files: Files | undefined }> {
  const cycle = newStagedCycle();
  change(cycle);
  const { github, root, stagedFilesFolder, localRunsFolder } = prepare(t, cycle);
  github.failures = failures;
  if (stageHolds) write(stagedFilesFolder, stageHolds);
  if (stagedFolderUnwritable) writeFileSync(dirname(stagedFilesFolder), "");
  const scratch = join(root, "tmp");
  mkdirSync(scratch);
  process.env.TMPDIR = scratch;
  const staging = await stageRetro(
    { kind: "pr", repo, pr, willPost },
    { github: github.fetch, stagedFilesFolder, localRunsFolder },
  );
  assert.deepEqual(readdirSync(scratch), []);
  return { staging, files: filesIn(stagedFilesFolder) };
}
