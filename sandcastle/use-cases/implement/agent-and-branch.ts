import { claudeResultIn } from "../../adapters/claude.ts";
import type { ClaudeResult } from "../../adapters/claude.ts";
import { GitError, fetchBranch, moveLocalBranch } from "../../adapters/git/git.ts";
import { messageOf, preservedWorktreeOf } from "./errors.ts";
import type {
  ImplementAgentAnswer,
  ImplementAgentRequest,
  ImplementRunDependencies,
} from "./implement.ts";
import type { RunRecorder } from "./run-summary.ts";
import { SandboxNotPrepared, prepareSandbox } from "./sandbox.ts";
import type { ImplementSandbox, SandboxFolders } from "./sandbox.ts";
import { ImplementStopped, reading } from "./stopped.ts";

export async function ask(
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

export async function startBranch(checkout: string, branch: string): Promise<string> {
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

export async function sandboxFor(folders: SandboxFolders): Promise<ImplementSandbox> {
  try {
    return await prepareSandbox(folders);
  } catch (error) {
    if (!(error instanceof SandboxNotPrepared)) throw error;
    const publicReason = "can't prepare the sandbox";
    throw new ImplementStopped("failed", `${publicReason}: ${error.message}`, { publicReason });
  }
}
