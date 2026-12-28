import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { runPoller } from "../../interface.ts";
import type { PollerDependencies, PollerEnd, TaskStart } from "../../interface.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeIssue } from "../fakes/github.ts";

export const NOT_BUILT = { expectFailure: /not implemented/ };

export const REPO = "acme/shop";

type PullChanges = {
  title?: string;
  branch?: string;
  draft?: boolean;
  labels?: string[];
  state?: "open" | "closed";
};

const newPull = ({ number, ...changes }: PullChanges & { number: number }) => ({
  number,
  title: `PR ${number}`,
  branch: `feature-${number}`,
  draft: true,
  labels: ["sf:local", "agent:review"],
  state: "open" as "open" | "closed",
  closedAt: null,
  merged: false,
  ...changes,
});

function newFolder(t: TestContext): string {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "poll-")));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

function installGh(t: TestContext, answers: Record<string, string>): void {
  const bin = newFolder(t);
  const cases = Object.entries(answers).map(
    ([folder, repo]) =>
      `  "${folder}: repo view --json nameWithOwner --jq .nameWithOwner") echo ${repo} ;;`,
  );
  const script = [
    "#!/bin/sh",
    'case "$(pwd -P): $*" in',
    ...cases,
    '  *) echo "no git remotes found" >&2; exit 1 ;;',
    "esac",
  ];
  writeFileSync(join(bin, "gh"), `${script.join("\n")}\n`, { mode: 0o755 });
  process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
}

export function aPoller(t: TestContext) {
  const repository = {
    name: REPO,
    pulls: [] as ReturnType<typeof newPull>[],
    artifacts: [],
    workflows: [],
    workflowRuns: [],
    branches: {},
  };
  const github = fakeGithub(t, ["GET issues", "GET issue/dependencies/blocked_by"], {
    repository,
  });
  const checkoutFolder = newFolder(t);
  installGh(t, { [checkoutFolder]: REPO });

  const started: TaskStart[] = [];
  const waits: number[] = [];
  const printed: string[] = [];
  const failingTasks = new Map<number, string>();
  const onTask = new Map<number, () => void>();
  let blockersAnswer: (() => Response) | undefined;
  let nextWait = Promise.withResolvers<void>();
  let wakeUp = (): void => assert.fail("the poller is not waiting");
  let ended: Promise<PollerEnd> | undefined;

  const dependencies: PollerDependencies = {
    github: async (input, init) =>
      blockersAnswer && String(input).includes("/dependencies/blocked_by")
        ? Object.defineProperty(blockersAnswer(), "url", { value: String(input) })
        : github.fetch(input, init),
    checkoutFolder,
    claudeCredentials: { CLAUDE_CODE_OAUTH_TOKEN: "fake-token" },
    runTask: async (start) => {
      started.push(start);
      onTask.get(start.number)?.();
      const error = failingTasks.get(start.number);
      if (error) throw new Error(error);
    },
    wait: (seconds) => {
      waits.push(seconds);
      nextWait.resolve();
      return new Promise((resume) => {
        wakeUp = resume;
      });
    },
    printLine: (line) => {
      printed.push(line);
    },
  };

  const waitingOrEnded = async (): Promise<PollerEnd | "waiting"> =>
    Promise.race([
      nextWait.promise.then(() => "waiting" as const),
      ended ?? assert.fail("the poller was not started"),
    ]);

  return {
    github,
    dependencies,
    started,
    waits,
    printed,
    ticket: (number: number, labels: string[], changes: Partial<FakeIssue> = {}): FakeIssue => {
      const issue = newIssue({ repo: REPO, number, title: `Ticket ${number}`, labels, ...changes });
      github.issues.push(issue);
      return issue;
    },
    pull: (number: number, changes: PullChanges = {}): void => {
      repository.pulls.push(newPull({ number, ...changes }));
    },
    taskFails: (number: number, error: string): void => {
      failingTasks.set(number, error);
    },
    duringTask: (number: number, change: () => void): void => {
      onTask.set(number, change);
    },
    blockersAnswerWith: (answer: () => Response): void => {
      blockersAnswer = answer;
    },
    run: (...commandLine: string[]): Promise<PollerEnd> => runPoller(commandLine, dependencies),
    watch: (...commandLine: string[]): Promise<PollerEnd | "waiting"> => {
      ended = runPoller(commandLine, dependencies);
      return waitingOrEnded();
    },
    lookAgain: (): Promise<PollerEnd | "waiting"> => {
      nextWait = Promise.withResolvers<void>();
      wakeUp();
      return waitingOrEnded();
    },
  };
}

export type TestedPoller = ReturnType<typeof aPoller>;

export const startsOf = ({ started }: TestedPoller): string[] =>
  started.map(({ task, number }) => `${task} ${number}`);

export function assertPrinted({ printed }: TestedPoller, ...fragments: string[]): void {
  const line = printed.find((text) => fragments.every((fragment) => text.includes(fragment)));
  assert.ok(line, `no line has ${fragments.join(" + ")} in:\n${printed.join("\n")}`);
}

export function assertStopped(
  poller: TestedPoller,
  end: PollerEnd | "waiting",
  result: "refused" | "failed",
  ...fragments: string[]
): void {
  assert.ok(end !== "waiting" && end.result === result, JSON.stringify(end));
  for (const fragment of fragments) assert.ok(end.reason.includes(fragment), end.reason);
  assert.deepEqual(poller.waits, []);
}
