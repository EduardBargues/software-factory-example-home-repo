import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { raiseMutationBaseline } from "../../interface.ts";
import { fakeGh } from "../fakes/gh.ts";
import { fakeGithub } from "../fakes/github.ts";
import type { FakeRepo } from "../fakes/github-repo.ts";
import { baselineOf, gradedWhole, scored } from "./dsl.ts";

const REPO = "acme/shop";
const HEAD = "abc1234def5678";
const BASELINE = "mutation-baseline.json";

function aMergedPr(t: TestContext, grading: object | null, { merged = true, baseline = "" } = {}) {
  const pull = { number: 7, branch: "feature", state: "closed" as const, closedAt: "2027-01-01" };
  const repository: FakeRepo = {
    pulls: [{ ...pull, merged, headCommit: HEAD }],
    artifacts: [],
    workflows: [],
    workflowRuns: [],
    branches: baseline ? { "mutation-baseline": { [BASELINE]: baseline } } : {},
  };
  const github = fakeGithub(t, [], { repository });
  const gh = fakeGh(t, REPO);
  if (grading) {
    const createdAt = "2027-01-01T10:00:00Z";
    const run = { id: 500, workflow: "grade-tests.yml", commit: HEAD, createdAt, jobs: [] };
    repository.workflowRuns.push({ ...run, conclusion: "success" });
    const name = `test-grading-${HEAD}-base1`;
    repository.artifacts.push({ id: 5000, name, runId: 500, expired: false });
    gh.keep({ id: 500, artifact: name, files: { "test-grading.json": JSON.stringify(grading) } });
  }
  return {
    raise: () => raiseMutationBaseline({ repo: REPO, number: 7 }, { github: github.fetch }),
    baseline: () => JSON.parse(repository.branches["mutation-baseline"]?.[BASELINE] ?? "null"),
  };
}

const graded = (...files: ReturnType<typeof scored>[]) => ({ ...gradedWhole(files), commit: HEAD });

test("a merge starts the baseline with the files it graded", async (t) => {
  const pr = aMergedPr(t, graded(scored("src/poll.py", 8, 10)));
  assert.deepEqual(await pr.raise(), { result: "raised", files: ["src/poll.py"] });
  assert.deepEqual(pr.baseline(), { files: { "src/poll.py": { caught: 8, total: 10 } } });
});

test("a merge sets each graded file's score and keeps the others", async (t) => {
  const baseline = baselineOf(scored("src/poll.py", 5, 10), scored("src/git.py", 1, 2));
  const pr = aMergedPr(t, graded(scored("src/poll.py", 9, 10)), { baseline });
  assert.deepEqual(await pr.raise(), { result: "raised", files: ["src/poll.py"] });
  assert.deepEqual(pr.baseline(), {
    files: { "src/git.py": { caught: 1, total: 2 }, "src/poll.py": { caught: 9, total: 10 } },
  });
});

test("a grading that scored no files leaves the baseline as it is", async (t) => {
  const baseline = baselineOf(scored("src/poll.py", 5, 10));
  const pr = aMergedPr(t, { ...gradedWhole(null), commit: HEAD }, { baseline });
  assert.deepEqual(await pr.raise(), {
    result: "unchanged",
    reason: "the grading scored no whole file",
  });
  assert.deepEqual(pr.baseline(), JSON.parse(baseline));
});

test("a merge without a grading leaves the baseline as it is", async (t) => {
  const pr = aMergedPr(t, null);
  assert.deepEqual(await pr.raise(), {
    result: "unchanged",
    reason: "CI has no grading of this commit",
  });
  assert.equal(pr.baseline(), null);
});

test("a PR that wasn't merged is refused", async (t) => {
  const pr = aMergedPr(t, graded(scored("src/poll.py", 8, 10)), { merged: false });
  assert.deepEqual(await pr.raise(), { result: "refused", reason: "not-merged" });
});
