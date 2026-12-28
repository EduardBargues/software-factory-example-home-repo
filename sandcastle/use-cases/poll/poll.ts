import { GithubError } from "../../adapters/github/client.ts";
import { repoOfCheckout } from "../../adapters/github/checkout.ts";
import { messageOf } from "../../errors.ts";
import { commandOf } from "./command-line.ts";
import { nameOf, pickWork } from "./work.ts";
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
  return `both ${names.join(" and ")} are set, so it isn't clear which account pays. Unset one`;
}

const refused = (reason: string): PollerEnd => ({ result: "refused", reason });

const NOT_FOUND = 404;

export const runPoller: RunPoller = async (commandLine, dependencies) => {
  const { github, checkoutFolder, claudeCredentials, runTask, wait, printLine } = dependencies;
  const { command, problems } = commandOf(commandLine);
  if (problems.length) return refused(problems.join("; "));
  const credential = command.dryRun ? undefined : credentialProblem(claudeCredentials);
  if (credential) return refused(credential);

  let repo: string;
  try {
    repo = command.repo ?? (await repoOfCheckout(checkoutFolder));
  } catch (error) {
    return refused(
      `can't tell which repo to watch, name it with --repo owner/name: ${messageOf(error)}`,
    );
  }

  const attempted = new Set<string>();

  const runWork = async (work: Work): Promise<string | undefined> => {
    attempted.add(nameOf(work));
    printLine(`${nameOf(work)} "${work.title}" …`);
    try {
      await runTask({ task: work.task, repo, number: work.number });
      return undefined;
    } catch (error) {
      return `${nameOf(work)} failed: ${messageOf(error)}`;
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
    if (work && command.dryRun) printLine(`WOULD RUN ${nameOf(work)}`);
    else if (work) problem = await runWork(work);

    if (onlyOneLook) {
      return problem ? { result: "failed", reason: problem } : { result: "finished" };
    }
    if (problem) printLine(problem);
    if (!work) await wait(command.intervalSeconds);
  }
};
