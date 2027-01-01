import type { TestContext } from "node:test";
import { readMergeStep, runMergeStep } from "../../interface.ts";
import type { MergeStepEnd } from "../../interface.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeGithub, FakeIssue } from "../fakes/github.ts";
import type { FakePull, FakeRepo } from "../fakes/github-repo.ts";

export const REPO = "acme/shop";
export const HEAD = "a".repeat(40);
export const OTHER_COMMIT = "b".repeat(40);

export const exploreReport = (door: "one-way" | "two-way", verdict = "easy-call"): string =>
  [
    "## Request",
    "Poll once.",
    "",
    "## Door",
    `**${door}** — why`,
    "",
    "## Risks / open questions",
    "- none",
    "",
    `VERDICT: ${verdict} — because`,
  ].join("\n");

export type MergeWorld = {
  github: FakeGithub;
  repository: FakeRepo;
  pull: FakePull;
  ticket: FakeIssue;
  prComments: string[];
  printed: string[];
  merge: (verdict?: string) => Promise<MergeStepEnd>;
};

export function aMergeablePr(t: TestContext, change: Partial<FakePull> = {}): MergeWorld {
  const pull: FakePull = {
    number: 9,
    branch: "agent/implement/issue-7",
    state: "open",
    closedAt: null,
    merged: false,
    headCommit: HEAD,
    body: "## Merge Danger\n\n**Door:** two-way",
    labels: ["closes-ticket:7"],
    files: [{ filename: "src/poll.py" }],
    ...change,
  };
  const repository: FakeRepo = {
    name: REPO,
    pulls: [pull],
    artifacts: [],
    workflows: [],
    workflowRuns: [],
    branches: {},
  };
  const github = fakeGithub(t, ["GET issue/comments", "POST issue/comments"], { repository });
  const ticket = newIssue({ repo: REPO, number: 7, title: "Poll once" });
  ticket.actionsSay.push(exploreReport("two-way"));
  const prIssue = newIssue({ repo: REPO, number: 9, title: "Poll once", isPullRequest: true });
  github.issues.push(ticket, prIssue);
  const printed: string[] = [];
  return {
    github,
    repository,
    pull,
    ticket,
    prComments: prIssue.comments,
    printed,
    async merge(verdict = "good-as-is") {
      const request = await readMergeStep([REPO, "9", HEAD, verdict], github.fetch);
      if ("refused" in request) throw new Error(request.refused);
      return runMergeStep(request, {
        github: github.fetch,
        wait: async () => {},
        print: (text) => printed.push(text),
      });
    },
  };
}
