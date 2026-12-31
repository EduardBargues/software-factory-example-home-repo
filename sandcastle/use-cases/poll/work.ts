import { openBlockersOf, openTicketsLabelled } from "../../adapters/github/issues.ts";
import { openPullsOf } from "../../adapters/github/pulls.ts";
import { messageOf } from "./errors.ts";
import type { PolledTask, PollerDependencies } from "./poll.ts";

export type Work = { task: PolledTask; number: number; title: string };

type Found = Work & { exclusion: string | undefined };

const OWNER_LABEL = "sf:local";
const VERDICT_PREFIX = "verdict:";
const IMPLEMENT_BRANCH_PREFIX = "sandcastle-implement/issue-";

export const taskAndNumber = ({ task, number }: Work): string => `${task} #${number}`;

async function workOn(repo: string, github: typeof fetch): Promise<Found[]> {
  const pulls = await openPullsOf(repo, github);
  const tickets = await openTicketsLabelled(repo, OWNER_LABEL, github);
  const branches = new Set(pulls.map(({ branch }) => branch));

  const waitingFor = <T extends { number: number; title: string; labels: string[] }>(
    task: PolledTask,
    items: readonly T[],
    exclusionOf: (item: T) => string | undefined,
  ): Found[] =>
    items
      .filter(({ labels }) => labels.includes(OWNER_LABEL) && labels.includes(`agent:${task}`))
      .toSorted((a, b) => a.number - b.number)
      .map((item) => ({
        task,
        number: item.number,
        title: item.title,
        exclusion: exclusionOf(item),
      }));

  return [
    ...waitingFor("review", pulls, ({ draft }) => (draft ? undefined : "already ready (reviewed)")),
    ...waitingFor("implement", tickets, ({ number }) =>
      branches.has(`${IMPLEMENT_BRANCH_PREFIX}${number}`) ? "open PR exists" : undefined,
    ),
    ...waitingFor("explore", tickets, ({ labels }) =>
      labels.some((label) => label.startsWith(VERDICT_PREFIX)) ? "has verdict:*" : undefined,
    ),
  ];
}

export async function pickWork(
  { repo, attempted, showPlan }: { repo: string; attempted: Set<string>; showPlan: boolean },
  { github, printLine }: Pick<PollerDependencies, "github" | "printLine">,
): Promise<Work | undefined> {
  const found = await workOn(repo, github);
  for (const work of found) {
    if (work.task === "implement" && work.exclusion) attempted.delete(taskAndNumber(work));
  }
  const waiting = found.filter((work) => !work.exclusion && !attempted.has(taskAndNumber(work)));
  const count = (task: PolledTask) => waiting.filter((work) => work.task === task).length;
  printLine(
    `${count("review")} PRs to review · ${count("implement")} to implement · ${count("explore")} to explore`,
  );
  if (showPlan) {
    for (const work of found) {
      if (work.exclusion) printLine(`  excluded ${taskAndNumber(work)} — ${work.exclusion}`);
    }
    for (const [index, work] of waiting.entries()) {
      printLine(`  ${index + 1}. ${taskAndNumber(work)} "${work.title}"`);
    }
  }
  for (const work of waiting) {
    if (work.task === "review") return work;
    const blockers = await openBlockersOf({ repo, number: work.number }, github).catch((error) => {
      throw new Error(`can't read the blockers of #${work.number}: ${messageOf(error)}`);
    });
    if (blockers.length === 0) return work;
    printLine(
      `skip ${taskAndNumber(work)} "${work.title}" — blocked by ${blockers.length} open issue(s).`,
    );
  }
  return undefined;
}
