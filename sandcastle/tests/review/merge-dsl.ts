import type { TestContext } from "node:test";
import { readMergeStep, runMergeStep } from "../../interface.ts";
import type { BlastRadius, MergeStepEnd, MergeStepReading } from "../../interface.ts";
import { fakeGh } from "../fakes/gh.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeGithub, FakeIssue } from "../fakes/github.ts";
import type { FakePull, FakeRepo } from "../fakes/github-repo.ts";

export const REPO = "acme/shop";
export const HEAD = "a".repeat(40);
export const OTHER_COMMIT = "b".repeat(40);

type Conclusion = "success" | "failure" | "cancelled" | "neutral" | "skipped" | null;

export const exploreReport = (
  door: "one-way" | "two-way",
  verdict = "easy-call",
  blastRadius: BlastRadius | null = "small",
): string =>
  [
    "## Request",
    "Poll once.",
    "",
    ...(blastRadius === null ? [] : ["## Blast radius", `**${blastRadius}** — why`, ""]),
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
  prIssue: FakeIssue;
  prComments: string[];
  waits: number[];
  printed: string[];
  check: (name: string, conclusion: Conclusion, commit?: string) => void;
  graded: (grading: object) => void;
  onWait: (act: () => void) => void;
  read: (args?: string[]) => Promise<MergeStepReading>;
  merge: (verdict?: string) => Promise<MergeStepEnd>;
};

export function aReviewedPr(t: TestContext, change: Partial<FakePull> = {}): MergeWorld {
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
    checkRuns: [],
  };
  const github = fakeGithub(
    t,
    ["GET issue/comments", "POST issue/comments", "GET issues", "POST issue/labels"],
    { repository },
  );
  const gh = fakeGh(t, REPO);
  const ticket = newIssue({ repo: REPO, number: 7, title: "Poll once" });
  ticket.actionsSay.push(exploreReport("two-way"));
  const prIssue = newIssue({ repo: REPO, number: 9, title: "Poll once", isPullRequest: true });
  github.issues.push(ticket, prIssue);
  const waits: number[] = [];
  const printed: string[] = [];
  const onWaits: (() => void)[] = [];
  const world: MergeWorld = {
    github,
    repository,
    pull,
    ticket,
    prIssue,
    prComments: prIssue.comments,
    waits,
    printed,
    check(name, conclusion, commit = HEAD) {
      const runs = repository.checkRuns ?? [];
      const status = conclusion === null ? "in_progress" : "completed";
      runs.push({ id: 100 + runs.length, commit, name, status, conclusion });
    },
    graded(grading) {
      const id = 500 + repository.workflowRuns.length;
      const createdAt = "2026-12-31T10:00:00Z";
      const workflow = "grade-tests.yml";
      repository.workflowRuns.push({
        id,
        workflow,
        commit: HEAD,
        createdAt,
        conclusion: "success",
        jobs: [],
      });
      const name = `test-grading-${HEAD}-base${id}`;
      repository.artifacts.push({ id: id * 10, name, runId: id, expired: false });
      const text = JSON.stringify({ commit: HEAD, ...grading });
      gh.keep({ id, artifact: name, files: { "test-grading.json": text } });
    },
    onWait: (act) => onWaits.push(act),
    read: (args = [REPO, "9", HEAD, "good-as-is"]) => readMergeStep(args, github.fetch),
    async merge(verdict = "good-as-is") {
      const request = await readMergeStep([REPO, "9", HEAD, verdict], github.fetch);
      if ("refused" in request) throw new Error(request.refused);
      return runMergeStep(request, {
        github: github.fetch,
        wait: async (ms) => {
          waits.push(ms);
          onWaits.shift()?.();
        },
        print: (text) => printed.push(text),
      });
    },
  };
  world.check("review / verdict", "success");
  return world;
}

export function aMergeablePr(t: TestContext, change: Partial<FakePull> = {}): MergeWorld {
  const world = aReviewedPr(t, change);
  world.check("brakes", "success");
  world.check("tests / gaps", "success");
  world.graded({ result: "graded", caught: 4, gaps: [] });
  return world;
}
