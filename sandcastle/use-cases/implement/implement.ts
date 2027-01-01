import { claudeResultIn } from "../../adapters/claude.ts";
import type { ClaudeResult } from "../../adapters/claude.ts";
import {
  GitError,
  commitAt,
  fetchBranch,
  moveLocalBranch,
  originIs,
  originRepoOf,
  replaceOnOrigin,
} from "../../adapters/git.ts";
import type { IssueRef } from "../../adapters/github/client.ts";
import type { ClaudeSettings } from "../../claude-settings/interface.ts";
import { messageOf, preservedWorktreeOf } from "./errors.ts";
import { plainLine } from "./report-core.ts";
import { recordRun } from "./run-summary.ts";
import type { RunRecorder } from "./run-summary.ts";
import { readLocalSetup } from "./local-setup.ts";
import { SandboxNotPrepared, prepareSandbox } from "./sandbox.ts";
import type { ImplementSandbox, SandboxFolders } from "./sandbox.ts";
import type { ImplementCredential } from "./local-setup.ts";
import { publish, pullRequestText, writePlan } from "./publish.ts";
import { withPlan } from "./prs-checklist.ts";
import type { Plan } from "./prs-checklist.ts";
import type { ImplementRequest } from "./request.ts";
import { stageTicket } from "./stage.ts";
import { ImplementStopped, reading } from "./stopped.ts";
import { leftUncommitted, refuseUnpublishable } from "./work.ts";

export type AcceptedImplementRequest = Exclude<ImplementRequest, { kind: "refused" }>;

export type ImplementAgentRequest = ClaudeSettings & {
  credential: ImplementCredential;
  branch: string;
  sandbox: ImplementSandbox;
  skillsFolder: string;
  onOutputLine: (line: string) => void;
};

export type ImplementAgentAnswer = {
  output: string;
  sessionFile: string | null;
  uncommittedWorktree: string | null;
};

export type ImplementRunDependencies = {
  github: typeof fetch;
  claude: (request: ImplementAgentRequest) => Promise<ImplementAgentAnswer>;
  print: (plan: string) => void;
  checkout: string;
  hubFolder: string;
  factoryFolder: string;
  settingsFile: string;
  localRunsFolder: string;
};

export type ImplementRun =
  | { result: "committed"; branch: string }
  | { result: "pr-opened"; url: string }
  | { result: "refused" | "failed"; reason: string };

type ReadyRun = {
  ticket: IssueRef;
  willPost: boolean;
  settings: ClaudeSettings;
  credential: ImplementCredential;
};

const LABELS = ["sf:local", "agent:review"];

const WORDING = {
  startedBy: "a local sandcastle implement run",
  brakesRanIn: " inside the Seatbelt sandbox",
  signature: "\n\n<sub>— local sandcastle implement runner (coexisting pilot)</sub>",
};

async function ask(
  claude: ImplementRunDependencies["claude"],
  request: Omit<ImplementAgentRequest, "onOutputLine">,
  record: RunRecorder,
): Promise<ImplementAgentAnswer> {
  let result: ClaudeResult | undefined;
  const onOutputLine = (line: string): void => {
    result = claudeResultIn(line) ?? result;
  };
  const failure = (): string | undefined => (result?.kind === "failed" ? result.reason : undefined);
  const agentFailed = (reason: string, worktree: string | null | undefined) => {
    const partialWork = worktree ? ` (its partial work is in ${worktree})` : "";
    return new ImplementStopped("failed", `the agent failed: ${reason}${partialWork}`);
  };
  const answer = await claude({ ...request, onOutputLine }).catch((error: unknown) => {
    throw agentFailed(failure() ?? messageOf(error), preservedWorktreeOf(error));
  });
  const { sessionFile, uncommittedWorktree } = answer;
  record.session({ iterations: sessionFile ? [{ sessionFilePath: sessionFile }] : [] });
  const reason = failure();
  if (reason !== undefined) throw agentFailed(reason, uncommittedWorktree);
  return answer;
}

async function startBranch(checkout: string, branch: string): Promise<string> {
  const base = await reading("the main branch", fetchBranch(checkout, "main"));
  try {
    await moveLocalBranch(checkout, branch, base);
  } catch (error) {
    if (!(error instanceof GitError)) throw error;
    throw new ImplementStopped(
      "refused",
      `can't start ${branch} again: ${error.message}. An earlier run may have left its worktree: look at it, remove it with git worktree remove --force, then run it again`,
    );
  }
  return base;
}

async function sandboxFor(folders: SandboxFolders): Promise<ImplementSandbox> {
  try {
    return await prepareSandbox(folders);
  } catch (error) {
    if (!(error instanceof SandboxNotPrepared)) throw error;
    const publicReason = "can't prepare the sandbox";
    throw new ImplementStopped("failed", `${publicReason}: ${error.message}`, { publicReason });
  }
}

function dryRunPlan(plan: Plan | undefined, output: string): Partial<Plan> | undefined {
  const body = withPlan(plan?.body, output);
  return body === undefined
    ? undefined
    : { url: plan?.url ?? "(the plan comment a post writes)", body };
}

async function implementTicket(
  { ticket, willPost, settings, credential }: ReadyRun,
  record: RunRecorder,
  dependencies: ImplementRunDependencies,
): Promise<ImplementRun> {
  const { github, claude, print, checkout, hubFolder } = dependencies;
  if (!(await originIs(checkout, ticket.repo))) {
    throw new ImplementStopped("refused", `${checkout} is not a checkout of ${ticket.repo}`);
  }
  const branch = `sandcastle-implement/issue-${ticket.number}`;
  const { title, plan } = await stageTicket(ticket, { github, checkout, branch, willPost });
  const base = await startBranch(checkout, branch);
  const sandbox = await sandboxFor(dependencies);
  const asked = { ...settings, credential, branch, sandbox, skillsFolder: hubFolder };
  const { output, uncommittedWorktree } = await ask(claude, asked, record);
  if (uncommittedWorktree) throw leftUncommitted(uncommittedWorktree);
  const head = await reading("the agent's commits", commitAt(checkout, `refs/heads/${branch}`));
  await refuseUnpublishable(checkout, { base, head });
  const planned = willPost
    ? await writePlan(ticket, { plan, summary: output }, github)
    : dryRunPlan(plan, output);
  const text = pullRequestText({ number: ticket.number, title, plan: planned }, output, WORDING);
  print(
    [
      `\n===== IMPLEMENT PLAN (issue #${ticket.number}) =====\n`,
      `Branch:  ${branch}  (at ${head.slice(0, 8)})`,
      `PR:      draft, base main, title "${text.title}"`,
      `Labels:  ${[text.ticketLabel, ...LABELS].join(" + ")}  (on the PR)`,
      `\n----- PR body -----\n${text.body}\n-------------------\n`,
    ].join("\n"),
  );
  if (!willPost) {
    record.end("committed", branch);
    return { result: "committed", branch };
  }
  const push = () => replaceOnOrigin(checkout, branch, head);
  const url = await publish({ ...text, repo: ticket.repo, branch, labels: LABELS, push }, github);
  record.end("pr-opened", url);
  return { result: "pr-opened", url };
}

export async function runImplement(
  request: AcceptedImplementRequest,
  dependencies: ImplementRunDependencies,
): Promise<ImplementRun> {
  const setup = readLocalSetup(dependencies.settingsFile);
  if (setup.kind === "refused") return { result: "refused", reason: setup.reason };
  const { settings, credential } = setup;
  const { checkout, localRunsFolder } = dependencies;
  const repo = request.repo ?? (await originRepoOf(checkout));
  if (!repo) {
    const reason = `the origin of ${checkout} is not a GitHub repo: name the ticket's repo with --repo owner/name`;
    return { result: "refused", reason };
  }

  const ticket = { repo, number: request.ticket };
  const willPost = request.kind === "post";
  const record = recordRun({
    task: "implement",
    repo,
    target: { kind: "issue", number: ticket.number },
    model: settings.model,
    posted: willPost,
    dir: localRunsFolder,
  });
  const write = (exitCode: number): void => {
    const file = record.write(exitCode);
    if (file) console.error(`[implement] run summary: ${file}`);
  };
  process.once("exit", write);
  let codeIfUnexplained = 1;
  try {
    const run = await implementTicket(
      { ticket, willPost, settings, credential },
      record,
      dependencies,
    );
    codeIfUnexplained = 0;
    return run;
  } catch (error) {
    if (!(error instanceof ImplementStopped)) throw error;
    const { result, message: reason, published } = error;
    record.fail(plainLine(reason), { posted: published.posted });
    return { result, reason };
  } finally {
    process.off("exit", write);
    write(codeIfUnexplained);
  }
}
