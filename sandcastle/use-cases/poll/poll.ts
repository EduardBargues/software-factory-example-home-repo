import { originRepoOf } from "../../adapters/git/git.ts";
import { GithubError } from "../../adapters/github/client.ts";
import { messageOf } from "./errors.ts";
import { commandOf } from "./command-line.ts";
import { taskAndNumber, pickWork } from "./work.ts";
import type { Work } from "./work.ts";

export type PolledTask = "review" | "implement" | "explore";

export type TaskStart = { task: PolledTask; repo: string; number: number };

export type PollerDependencies = {
  github: typeof fetch;
  checkoutFolder: string;
  claudeCredentials: { CLAUDE_CODE_OAUTH_TOKEN?: string; ANTHROPIC_API_KEY?: string };
  runTask: (start: TaskStart) => Promise<void>;
  wait: (seconds: number) => Promise<void>;
  printLine: (line: string) => void;
};

export type PollerEnd =
  | { result: "finished" }
  | { result: "refused"; reason: string }
  | { result: "failed"; reason: string };

export type RunPoller = (
  commandLine: readonly string[],
  dependencies: PollerDependencies,
) => Promise<PollerEnd>;

const HOW_TO_GET_A_CREDENTIAL =
  "no Claude credential is set, and the sandbox can't use your Keychain login. Run `claude setup-token` and put CLAUDE_CODE_OAUTH_TOKEN=<token> in .sandcastle/.env, or set ANTHROPIC_API_KEY=<key> there for API billing";

function credentialProblem(credentials: PollerDependencies["claudeCredentials"]) {
  const names = Object.entries(credentials).flatMap(([name, value]) => (value ? [name] : []));
  if (names.length === 0) return HOW_TO_GET_A_CREDENTIAL;
  if (names.length === 1) return undefined;
  return `both ${names.join(" and ")} are set, so it isn't clear which account pays. Run \`./.sandcastle/start.sh --setup\` to keep one`;
}

const refused = (reason: string): PollerEnd => ({ result: "refused", reason });

const NOT_FOUND = 404;

export const runPoller: RunPoller = async (commandLine, dependencies) => {
  const { github, checkoutFolder, claudeCredentials, runTask, wait, printLine } = dependencies;
  const command = commandOf(commandLine);
  if ("problems" in command) return refused(command.problems.join("; "));
  const credential = command.dryRun ? undefined : credentialProblem(claudeCredentials);
  if (credential) return refused(credential);

  const repo = command.repo ?? (await originRepoOf(checkoutFolder));
  if (!repo) {
    return refused(
      `the origin of ${checkoutFolder} is not a GitHub repo, name the one to watch with --repo owner/name`,
    );
  }

  const attempted = new Set<string>();

  const runWork = async (work: Work): Promise<string | undefined> => {
    attempted.add(taskAndNumber(work));
    const kind = work.task === "review" ? "PR" : "issue";
    printLine(`${work.task} ${kind} #${work.number} "${work.title}" …`);
    try {
      await runTask({ task: work.task, repo, number: work.number });
      return undefined;
    } catch (error) {
      return `${taskAndNumber(work)} failed: ${messageOf(error)}`;
    }
  };

  const onlyOneLook = command.once || command.dryRun;
  if (!onlyOneLook) {
    printLine(
      `watching ${repo} (review > implement > explore, sf:local-owned), idle interval ${command.intervalSeconds}s. Ctrl-C to stop.`,
    );
  }
  while (true) {
    let work: Work | undefined;
    let problem: string | undefined;
    try {
      work = await pickWork({ repo, attempted, showPlan: command.dryRun }, { github, printLine });
    } catch (error) {
      if (error instanceof GithubError && error.status === NOT_FOUND) {
        return refused(`${repo} doesn't exist on GitHub, or your gh login can't see it`);
      }
      problem = `could not read ${repo}: ${messageOf(error)}`;
    }
    if (work && command.dryRun) printLine(`WOULD RUN ${taskAndNumber(work)}`);
    else if (work) problem = await runWork(work);

    if (onlyOneLook) {
      return problem ? { result: "failed", reason: problem } : { result: "finished" };
    }
    if (problem) printLine(problem);
    if (!work) await wait(command.intervalSeconds);
  }
};
