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

type CiRun = {
  commit?: string;
  workflow?: string;
  unfinished?: boolean;
  grading?: object;
  of?: string;
  file?: string;
  expired?: boolean;
};

function aMergedPr(t: TestContext, grading: object | null, { merged = true, baseline = "" } = {}) {
  const pull = { number: 7, branch: "feature", state: "closed" as const, closedAt: "2027-01-01" };
  const repository: FakeRepo = {
    name: REPO,
    commitMessages: [],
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
    repository,
    gh,
    ran({ commit = HEAD, workflow = "grade-tests.yml", unfinished = false, ...run }: CiRun) {
      const id = 600 + repository.workflowRuns.length;
      const conclusion = unfinished ? null : "success";
      const createdAt = "2027-01-01T11:00:00Z";
      repository.workflowRuns.push({ id, workflow, commit, createdAt, conclusion, jobs: [] });
      if (run.grading === undefined) return;
      const name = `test-grading-${run.of ?? commit}-base${id}`;
      repository.artifacts.push({ id: id * 10, name, runId: id, expired: run.expired ?? false });
      const text = JSON.stringify(run.grading);
      gh.keep({ id, artifact: name, files: { [run.file ?? "test-grading.json"]: text } });
    },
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

test("a merge that lost a race to another merge writes again on top of it", async (t) => {
  const baseline = baselineOf(scored("src/git.py", 1, 2));
  const pr = aMergedPr(t, graded(scored("src/poll.py", 9, 10)), { baseline });
  pr.repository.onceContentsAreRead = () => {
    const files = pr.repository.branches["mutation-baseline"] ?? {};
    files[BASELINE] = baselineOf(scored("src/git.py", 2, 2), scored("src/zip.py", 1, 1));
  };
  assert.deepEqual(await pr.raise(), { result: "raised", files: ["src/poll.py"] });
  assert.deepEqual(pr.baseline(), {
    files: {
      "src/git.py": { caught: 2, total: 2 },
      "src/poll.py": { caught: 9, total: 10 },
      "src/zip.py": { caught: 1, total: 1 },
    },
  });
});

test("a baseline that can't be read is left as it is, and the raise fails", async (t) => {
  const pr = aMergedPr(t, graded(scored("src/poll.py", 9, 10)), { baseline: "not json" });
  assert.deepEqual(await pr.raise(), {
    result: "failed",
    error: "mutation-baseline.json on mutation-baseline can't be read, so it was left as it is",
  });
  assert.equal(pr.repository.branches["mutation-baseline"]?.[BASELINE], "not json");
});

test("the baseline lists its files in a fixed order", async (t) => {
  const baseline = baselineOf(scored("src/b_c.py", 1, 1), scored("src/B.py", 1, 1));
  const pr = aMergedPr(t, graded(scored("src/a.py", 1, 1)), { baseline });
  await pr.raise();
  const text = pr.repository.branches["mutation-baseline"]?.[BASELINE] ?? "";
  assert.deepEqual(Object.keys(JSON.parse(text).files), ["src/B.py", "src/a.py", "src/b_c.py"]);
  assert.ok(text.endsWith("}\n"));
});

test("a merged PR that doesn't exist is refused", async (t) => {
  const pr = aMergedPr(t, null);
  pr.repository.pulls.length = 0;
  assert.deepEqual(await pr.raise(), { result: "refused", reason: "pr-not-found" });
});

test("a merge sets every file it graded, and says which PR it was", async (t) => {
  const baseline = baselineOf(scored("src/zip.py", 1, 1));
  const pr = aMergedPr(t, graded(scored("src/poll.py", 9, 10), scored("src/git.py", 1, 2)), {
    baseline,
  });
  assert.deepEqual(await pr.raise(), { result: "raised", files: ["src/poll.py", "src/git.py"] });
  assert.deepEqual(Object.keys(pr.baseline().files), ["src/git.py", "src/poll.py", "src/zip.py"]);
  assert.deepEqual(pr.repository.commitMessages, ["Mutation baseline after #7"]);
});

test("the first raise starts the branch and says which PR it was", async (t) => {
  const pr = aMergedPr(t, graded(scored("src/poll.py", 9, 10)));
  await pr.raise();
  assert.deepEqual(pr.repository.commitMessages, ["Mutation baseline after #7"]);
});

test("a grading that wasn't graded leaves the baseline as it is, with its reason", async (t) => {
  const skipped = { result: "skipped", commit: HEAD, reason: "the tests already fail" };
  assert.deepEqual(await aMergedPr(t, skipped).raise(), {
    result: "unchanged",
    reason: "the tests already fail",
  });
  const nothing = { result: "nothing-to-grade", commit: HEAD, reason: "no changed code" };
  assert.deepEqual(await aMergedPr(t, nothing).raise(), {
    result: "unchanged",
    reason: "no changed code",
  });
});

test("a grading of another commit leaves the baseline as it is", async (t) => {
  const pr = aMergedPr(t, { ...graded(scored("src/poll.py", 9, 10)), commit: "other" });
  assert.deepEqual(await pr.raise(), { result: "unchanged", reason: "it graded another commit" });
});

test("a raise that GitHub refuses for another reason than a race isn't tried again", async (t) => {
  const baseline = baselineOf(scored("src/git.py", 1, 2));
  const pr = aMergedPr(t, graded(scored("src/poll.py", 9, 10)), { baseline });
  pr.repository.onceContentsAreRead = () => {
    delete pr.repository.branches["mutation-baseline"];
  };
  assert.equal((await pr.raise()).result, "failed");
});

const POLL_GRADED = graded(scored("src/poll.py", 9, 10));
const raisedPoll = { result: "raised", files: ["src/poll.py"] };

test("the raise reads only the grading workflows' artifacts of the PR's head", async (t) => {
  const pr = aMergedPr(t, null);
  pr.ran({ workflow: "ci.yml", grading: POLL_GRADED });
  pr.ran({ commit: "other", grading: POLL_GRADED, of: HEAD });
  pr.ran({ grading: POLL_GRADED, of: "other" });
  assert.deepEqual(await pr.raise(), {
    result: "unchanged",
    reason: "CI has no grading of this commit",
  });
});

test("the raise reads the newest grading, from the hub's own caller too", async (t) => {
  const pr = aMergedPr(t, null);
  pr.ran({ grading: graded(scored("src/poll.py", 1, 10)) });
  pr.ran({ workflow: "grade-tests-caller.yml", grading: POLL_GRADED });
  assert.deepEqual(await pr.raise(), raisedPoll);
  assert.deepEqual(pr.baseline().files["src/poll.py"], { caught: 9, total: 10 });
});

test("a grading still running or expired leaves the baseline as it is, and says so", async (t) => {
  const running = aMergedPr(t, null);
  running.ran({ unfinished: true });
  assert.deepEqual(await running.raise(), {
    result: "unchanged",
    reason: "CI hasn't finished grading",
  });
  const expired = aMergedPr(t, null);
  expired.ran({ grading: POLL_GRADED, expired: true });
  assert.deepEqual(await expired.raise(), {
    result: "unchanged",
    reason: "CI's grading has expired",
  });
});

test("an artifact without the grading file can't be read", async (t) => {
  const pr = aMergedPr(t, null);
  pr.ran({ grading: POLL_GRADED, file: "other.json" });
  assert.deepEqual(await pr.raise(), { result: "unchanged", reason: "the grading can't be read" });
});

test("a grading that can't be downloaded fails the raise", async (t) => {
  const pr = aMergedPr(t, null);
  pr.ran({ grading: POLL_GRADED });
  pr.gh.failNext("HTTP 403: Forbidden");
  assert.equal((await pr.raise()).result, "failed");
});
