import { claudeResultIn } from "../../adapters/claude.ts";
import type { ClaudeResult } from "../../adapters/claude.ts";
import { GitError, commitAt, moveLocalBranch, originRepoOf } from "../../adapters/git/git.ts";
import type { ClaudeSettings } from "../../claude-settings/interface.ts";
import { messageOf, preservedWorktreeOf } from "./errors.ts";
import { plainLine } from "./report-core.ts";
import { recordRun } from "./run-summary.ts";
import type { RunRecorder } from "./run-summary.ts";
import { agentFailed, leftUncommitted, sandboxNotPrepared } from "./failure.ts";
import { readLocalSetup } from "./local-setup.ts";
import type { ReviewCredential } from "./local-setup.ts";
import { stageReview } from "./prepare.ts";
import type { ReviewStop } from "./prepare.ts";
import { finishReview } from "./publish.ts";
import type { AgentWork, ReviewPreview, ReviewPublicationDependencies } from "./publish.ts";
import { reviewJsonSchema } from "./report-shape.ts";
import type { ReviewVerdict } from "./report.ts";
import type { ReviewRequest } from "./request.ts";
import { SandboxNotPrepared, prepareSandbox } from "./sandbox.ts";
import type { ReviewSandbox, SandboxFolders } from "./sandbox.ts";
import { refuseProtectedChanges } from "./work.ts";

export type AcceptedReviewRequest = Exclude<ReviewRequest, { kind: "refused" }>;

export type ReviewAgentRequest = ClaudeSettings & {
  credential: ReviewCredential;
  jsonSchema: string;
  branch: string;
  sandbox: ReviewSandbox;
  skillsFolder: string;
  onOutputLine: (line: string) => void;
};

export type ReviewAgentAnswer = {
  output: string;
  sessionFile: string | null;
  uncommittedWorktree: string | null;
};

export type ReviewRunDependencies = ReviewPublicationDependencies & {
  claude: (request: ReviewAgentRequest) => Promise<ReviewAgentAnswer>;
  hubFolder: string;
  factoryFolder: string;
  settingsFile: string;
  localRunsFolder: string;
};

export type ReviewRun = { result: "reviewed"; verdict: ReviewVerdict } | ReviewStop;

type ReadyRun = {
  request: AcceptedReviewRequest;
  repo: string;
  settings: ClaudeSettings;
  credential: ReviewCredential;
};

const LOCAL_WORDING = {
  brakesRanIn: " inside the Seatbelt sandbox",
  signature: "\n<sub>— local sandcastle review runner (coexisting pilot)</sub>",
  runLog: "It ran on a developer's machine: see its run summary there.",
};

async function ask(
  claude: ReviewRunDependencies["claude"],
  request: Omit<ReviewAgentRequest, "onOutputLine">,
): Promise<ReviewAgentAnswer> {
  let result: ClaudeResult | undefined;
  const onOutputLine = (line: string): void => {
    result = claudeResultIn(line) ?? result;
  };
  const failure = (): string | undefined => (result?.kind === "failed" ? result.reason : undefined);
  const answer = await claude({ ...request, onOutputLine }).catch((error: unknown) => {
    const worktree = preservedWorktreeOf(error);
    const partialWork = worktree ? ` (its partial work is in ${worktree})` : "";
    throw agentFailed(`${failure() ?? messageOf(error)}${partialWork}`);
  });
  const reason = failure();
  if (reason !== undefined) throw agentFailed(reason);
  return answer;
}

async function sandboxFor(folders: SandboxFolders): Promise<ReviewSandbox> {
  try {
    return await prepareSandbox(folders);
  } catch (error) {
    if (!(error instanceof SandboxNotPrepared)) throw error;
    throw sandboxNotPrepared(error.message);
  }
}

const previewOf = ({ pull, verdict, comment }: ReviewPreview): string =>
  [
    `\n===== REVIEW (${pull.url}) =====\n`,
    `${pull.title}\n`,
    comment,
    `\nVerdict: ${verdict}`,
    "\n==========================================\n",
  ].join("\n");

async function freeBranch(
  checkout: string,
  branch: string,
  head: string,
): Promise<ReviewStop | undefined> {
  try {
    await moveLocalBranch(checkout, branch, head);
    return undefined;
  } catch (error) {
    if (!(error instanceof GitError)) throw error;
    const reason = `can't check out ${branch}: ${error.message}. Switch your checkout to another branch, or remove the leftover worktree with git worktree remove, then run it again`;
    return { result: "refused", reason };
  }
}

async function reviewWith(
  { request, repo, settings, credential }: ReadyRun,
  record: RunRecorder,
  dependencies: ReviewRunDependencies,
): Promise<ReviewRun> {
  const { claude, print, checkout, hubFolder } = dependencies;
  const staged = await stageReview({ repo, number: request.pr }, "local", dependencies);
  const stopped = (stop: ReviewStop): ReviewStop => {
    record.fail(plainLine(stop.reason));
    return stop;
  };
  if (staged.result !== "staged") return stopped(staged);
  const { review, branch } = staged;
  const notFreed = await freeBranch(checkout, branch, review.head);
  if (notFreed) return stopped(notFreed);
  const work = async (): Promise<AgentWork> => {
    const sandbox = await sandboxFor(dependencies);
    const asked = {
      ...settings,
      credential,
      jsonSchema: reviewJsonSchema,
      branch,
      sandbox,
      skillsFolder: hubFolder,
    };
    const { output, sessionFile, uncommittedWorktree } = await ask(claude, asked);
    record.session({ iterations: sessionFile ? [{ sessionFilePath: sessionFile }] : [] });
    if (uncommittedWorktree) throw leftUncommitted(uncommittedWorktree);
    const head = await commitAt(checkout, `refs/heads/${branch}`);
    await refuseProtectedChanges(checkout, { base: review.head, head });
    return { answer: output, head };
  };
  const finished = await finishReview(
    {
      review,
      work,
      willPost: request.kind === "post",
      wording: LOCAL_WORDING,
      preview: (preview) => print(previewOf(preview)),
    },
    dependencies,
  );
  const { outcome, detail, posted } = finished.end;
  if (finished.result === "failed") {
    record.fail(detail, { posted });
    return { result: "failed", reason: finished.reason };
  }
  record.end(outcome, detail);
  return { result: "reviewed", verdict: finished.verdict };
}

export async function runReview(
  request: AcceptedReviewRequest,
  dependencies: ReviewRunDependencies,
): Promise<ReviewRun> {
  const setup = readLocalSetup(dependencies.settingsFile);
  if (setup.kind === "refused") return { result: "refused", reason: setup.reason };
  const { settings, credential } = setup;
  const { checkout } = dependencies;
  const repo = request.repo ?? (await originRepoOf(checkout));
  if (!repo) {
    const reason = `the origin of ${checkout} is not a GitHub repo: name the PR's repo with --repo owner/name`;
    return { result: "refused", reason };
  }

  const record = recordRun({
    task: "review",
    repo,
    target: { kind: "pr", number: request.pr },
    model: settings.model,
    posted: request.kind === "post",
    dir: dependencies.localRunsFolder,
  });
  const write = (exitCode: number): void => {
    const file = record.write(exitCode);
    if (file) console.error(`[review] run summary: ${file}`);
  };
  process.once("exit", write);
  let codeIfUnexplained = 1;
  try {
    const run = await reviewWith({ request, repo, settings, credential }, record, dependencies);
    codeIfUnexplained = 0;
    return run;
  } finally {
    process.off("exit", write);
    write(codeIfUnexplained);
  }
}
