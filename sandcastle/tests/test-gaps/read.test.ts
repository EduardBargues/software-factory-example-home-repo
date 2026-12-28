import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { readTestGrading } from "../../interface.ts";
import type { TestGrading } from "../../interface.ts";
import { fakeGh } from "../fakes/gh.ts";
import { fakeGithub } from "../fakes/github.ts";
import type { FakeRepo } from "../fakes/github-repo.ts";
import { COMMIT, gap, gradedWith } from "./dsl.ts";

const REPO = "acme/shop";

type CiRun = {
  commit?: string;
  workflow?: string;
  unfinished?: boolean;
  grading?: object | string;
  of?: string;
  file?: string;
  expired?: boolean;
};

function ciOf(t: TestContext) {
  const repository: FakeRepo = {
    name: REPO,
    pulls: [],
    artifacts: [],
    workflows: [],
    workflowRuns: [],
    branches: {},
  };
  const github = fakeGithub(t, [], { repository });
  const gh = fakeGh(t, REPO);
  return {
    github,
    gh,
    ran({ commit = COMMIT, workflow = "grade-tests.yml", unfinished = false, ...run }: CiRun) {
      const id = 500 + repository.workflowRuns.length;
      repository.workflowRuns.push({
        id,
        workflow,
        commit,
        createdAt: "2026-12-28T10:00:00Z",
        conclusion: unfinished ? null : "success",
        jobs: [],
      });
      if (run.grading === undefined) return;
      const name = `test-grading-${run.of ?? commit}-base${id}`;
      repository.artifacts.push({ id: id * 10, name, runId: id, expired: run.expired ?? false });
      const text = typeof run.grading === "string" ? run.grading : JSON.stringify(run.grading);
      gh.keep({ id, artifact: name, files: { [run.file ?? "test-grading.json"]: text } });
    },
    read: (): Promise<TestGrading> =>
      readTestGrading({ repo: REPO, commit: COMMIT }, { github: github.fetch }),
  };
}

const NONE = { result: "skipped", reason: "CI has no grading of this commit" };
const UNREADABLE = { result: "skipped", reason: "the grading can't be read" };

test("a graded commit gives its mutation score, rounded down", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: gradedWith([gap("src/poll.py", 42)], 5) });
  assert.deepEqual(await ci.read(), { result: "graded", score: 83 });
});

test("the hub's own grading is read too", async (t) => {
  const ci = ciOf(t);
  ci.ran({ workflow: "grade-tests-caller.yml", grading: gradedWith([]) });
  assert.deepEqual(await ci.read(), { result: "graded", score: 100 });
});

test("a commit without code to grade has nothing to grade", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: { result: "nothing-to-grade", commit: COMMIT, reason: "no code" } });
  assert.deepEqual(await ci.read(), { result: "nothing-to-grade" });
});

test("a grading CI skipped keeps CI's reason", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: { result: "skipped", commit: COMMIT, reason: "it took too long" } });
  assert.deepEqual(await ci.read(), { result: "skipped", reason: "it took too long" });
});

test("a grading CI is still making is skipped", async (t) => {
  const ci = ciOf(t);
  ci.ran({ unfinished: true });
  assert.deepEqual(await ci.read(), {
    result: "skipped",
    reason: "CI hasn't finished grading",
  });
});

test("a commit CI never graded is skipped", async (t) => {
  const ci = ciOf(t);
  ci.ran({ workflow: "ci.yml", unfinished: true });
  ci.ran({ commit: "0000000", grading: gradedWith([]) });
  assert.deepEqual(await ci.read(), NONE);
});

test("a grading that finished without a result is skipped", async (t) => {
  const ci = ciOf(t);
  ci.ran({});
  assert.deepEqual(await ci.read(), NONE);
});

test("a grading left by another workflow or another commit's run doesn't count", async (t) => {
  const ci = ciOf(t);
  ci.ran({ workflow: "ci.yml", grading: gradedWith([]) });
  ci.ran({ workflow: "upgrade-tests.yml", grading: gradedWith([]) });
  ci.ran({ commit: "0000000", of: COMMIT, grading: gradedWith([]) });
  ci.ran({ of: "0000000", grading: gradedWith([]) });
  assert.deepEqual(await ci.read(), NONE);
});

for (const [what, run] of [
  ["isn't JSON", { grading: "{" }],
  ["gives no reason for skipping", { grading: { result: "skipped", commit: COMMIT, reason: " " } }],
  ["lacks its file", { grading: gradedWith([]), file: "other.json" }],
] satisfies [string, CiRun][]) {
  test(`a grading that ${what} is skipped`, async (t) => {
    const ci = ciOf(t);
    ci.ran(run);
    assert.deepEqual(await ci.read(), UNREADABLE);
  });
}

test("an expired grading is skipped", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: gradedWith([]), expired: true });
  assert.deepEqual(await ci.read(), { result: "skipped", reason: "CI's grading has expired" });
});

test("a commit graded more than once gives the latest grading", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: gradedWith([gap("src/poll.py", 42)], 1) });
  ci.ran({ grading: gradedWith([gap("src/poll.py", 42)], 3) });
  ci.ran({ grading: gradedWith([]), expired: true });
  ci.ran({ unfinished: true });
  assert.deepEqual(await ci.read(), { result: "graded", score: 75 });
});

test("a grading behind a hundred other runs of the commit is found", async (t) => {
  const ci = ciOf(t);
  for (let each = 0; each < 100; each++) ci.ran({ workflow: "ci.yml" });
  ci.ran({ grading: gradedWith([]) });
  assert.deepEqual(await ci.read(), { result: "graded", score: 100 });
});

test("the grading is skipped when GitHub can't be read", async (t) => {
  const ci = ciOf(t);
  ci.github.outage = { status: 503, message: "Service Unavailable" };
  const grading = await ci.read();
  assert.equal(grading.result, "skipped");
  assert.match(
    grading.result === "skipped" ? grading.reason : "",
    /^GitHub couldn't be read: 503 Service Unavailable/,
  );
});

test("the grading is skipped when its file can't be downloaded", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: gradedWith([]) });
  ci.gh.failNext("HTTP 403: Forbidden");
  assert.deepEqual(await ci.read(), {
    result: "skipped",
    reason: "GitHub couldn't be read: HTTP 403: Forbidden",
  });
});
