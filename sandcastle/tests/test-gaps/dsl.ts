import type { TestContext } from "node:test";
import { checkTestGaps } from "../../interface.ts";
import type { TestGapsCheck } from "../../interface.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeGithub } from "../fakes/github.ts";

const REPO = "acme/shop";
const NUMBER = 7;
export const COMMIT = "abc1234def5678";

type Gap = { file: string; line: number; diff: string; reached: boolean };

export const gap = (file: string, line: number, diff = "-old\n+new"): Gap => ({
  file,
  line,
  diff,
  reached: true,
});

export const gradedWith = (gaps: Gap[], caught = 8, coverage: number | null = 96.4): object => ({
  result: "graded",
  commit: COMMIT,
  caught,
  coverage,
  gaps,
});

export type OpenPr = {
  github: FakeGithub;
  comments: string[];
  peopleSay: string[];
  rewriteBody: (body: string) => void;
  check: (grading: object | string | null, number?: number) => Promise<TestGapsCheck>;
};

export function anOpenPr(t: TestContext, body = ""): OpenPr {
  const pull = { number: NUMBER, branch: "feature", state: "open" as const, closedAt: null };
  const pulls = [{ ...pull, merged: false, body }];
  const repository = { pulls, artifacts: [], workflows: [], workflowRuns: [], branches: {} };
  const github = fakeGithub(t, ["GET issue/comments", "POST issue/comments", "PATCH comment"], {
    repository,
  });
  const issue = newIssue({ repo: REPO, number: NUMBER, title: "Tax", isPullRequest: true });
  github.issues.push(issue);
  return {
    github,
    comments: issue.comments,
    peopleSay: issue.peopleSay,
    rewriteBody: (text) => pulls.splice(0, 1, { ...pull, merged: false, body: text }),
    check: (grading, number = NUMBER) =>
      checkTestGaps(
        {
          repo: REPO,
          number,
          commit: COMMIT,
          grading:
            typeof grading === "string" || grading === null ? grading : JSON.stringify(grading),
        },
        { github: github.fetch },
      ),
  };
}
