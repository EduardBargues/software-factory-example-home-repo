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

export type Scored = { file: string; caught: number; total: number };

export const scored = (file: string, caught: number, total: number): Scored => ({
  file,
  caught,
  total,
});

export const gradedWhole = (files: Scored[] | null, gaps: Gap[] = []): object => ({
  ...gradedWith(gaps, files?.reduce((sum, { caught }) => sum + caught, 0) ?? 8),
  files,
});

export const baselineOf = (...files: Scored[]): string =>
  JSON.stringify({
    files: Object.fromEntries(files.map(({ file, caught, total }) => [file, { caught, total }])),
  });

export type OpenPr = {
  github: FakeGithub;
  comments: string[];
  peopleSay: string[];
  rewriteBody: (body: string) => void;
  misanswer: (method: string, path: RegExp, answer: unknown) => void;
  check: (grading: object | string | null, number?: number) => Promise<TestGapsCheck>;
};

export function anOpenPr(t: TestContext, body = "", baseline?: string): OpenPr {
  const pull = { number: NUMBER, branch: "feature", state: "open" as const, closedAt: null };
  const pulls = [{ ...pull, merged: false, body }];
  const branches: Record<string, Record<string, string>> = baseline
    ? { "mutation-baseline": { "mutation-baseline.json": baseline } }
    : {};
  const repository = { pulls, artifacts: [], workflows: [], workflowRuns: [], branches };
  const github = fakeGithub(t, ["GET issue/comments", "POST issue/comments", "PATCH comment"], {
    repository,
  });
  const issue = newIssue({ repo: REPO, number: NUMBER, title: "Tax", isPullRequest: true });
  github.issues.push(issue);
  const misanswers: { method: string; path: RegExp; answer: unknown }[] = [];
  const fetch: typeof globalThis.fetch = async (input, init) => {
    const { pathname } = new URL(String(input));
    const method = init?.method ?? "GET";
    const misanswer = misanswers.find((one) => one.method === method && one.path.test(pathname));
    if (!misanswer) return github.fetch(input, init);
    return Object.defineProperty(Response.json(misanswer.answer), "url", { value: String(input) });
  };
  return {
    github,
    comments: issue.comments,
    peopleSay: issue.peopleSay,
    rewriteBody: (text) => pulls.splice(0, 1, { ...pull, merged: false, body: text }),
    misanswer: (method, path, answer) => misanswers.push({ method, path, answer }),
    check: (grading, number = NUMBER) =>
      checkTestGaps(
        {
          repo: REPO,
          number,
          commit: COMMIT,
          grading:
            typeof grading === "string" || grading === null ? grading : JSON.stringify(grading),
        },
        { github: fetch },
      ),
  };
}
