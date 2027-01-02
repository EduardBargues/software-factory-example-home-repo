import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { BRANCH, FIX, aShopWithAPr, published, report } from "./dsl.ts";

type CiRun = {
  commit?: string;
  workflow?: string;
  unfinished?: boolean;
  grading?: object | string;
  of?: string;
  file?: string;
  expired?: boolean;
};

const GAP = { file: "src/poll.py", line: 42, diff: "-old\n+new", reached: true };

function ciOf(t: TestContext) {
  const shop = aShopWithAPr(t);
  const { gh, head, repository } = shop;
  return {
    shop,
    graded: (caught: number, ...gaps: object[]) => ({
      result: "graded",
      commit: head,
      caught,
      coverage: 90,
      gaps,
    }),
    ran({ commit = head, workflow = "grade-tests.yml", unfinished = false, ...run }: CiRun) {
      const id = 500 + repository.workflowRuns.length;
      const conclusion = unfinished ? null : "success";
      const createdAt = "2026-12-28T10:00:00Z";
      repository.workflowRuns.push({ id, workflow, commit, createdAt, conclusion, jobs: [] });
      if (run.grading === undefined) return;
      const name = `test-grading-${run.of ?? commit}-base${id}`;
      repository.artifacts.push({ id: id * 10, name, runId: id, expired: run.expired ?? false });
      const text = typeof run.grading === "string" ? run.grading : JSON.stringify(run.grading);
      gh.keep({ id, artifact: name, files: { [run.file ?? "test-grading.json"]: text } });
    },
    async shown(): Promise<string | undefined> {
      assert.equal((await published(shop)).end.detail, "good-as-is");
      return /^\*\*Test grading:\*\* (.*)$/m.exec(shop.comments[0] ?? "")?.[1];
    },
  };
}

const NONE = "skipped, CI has no grading of this commit";
const UNREADABLE = "skipped, the grading can't be read";

test("the review shows CI's mutation score, rounded down", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: ci.graded(5, GAP) });
  assert.equal(await ci.shown(), "graded, mutation score 83%");
});

test("an artifact whose workflow run is gone is passed over", async (t) => {
  const ci = ciOf(t);
  ci.shop.repository.artifacts.push({ id: 1, name: "coverage", expired: false });
  ci.ran({ grading: ci.graded(5, GAP) });
  assert.equal(await ci.shown(), "graded, mutation score 83%");
});

test("the review shows the score of the files CI graded whole", async (t) => {
  const ci = ciOf(t);
  const files = [
    { file: "src/poll.py", caught: 5, total: 10 },
    { file: "src/git.py", caught: 3, total: 4 },
  ];
  ci.ran({ grading: { ...ci.graded(6, GAP), files } });
  assert.equal(await ci.shown(), "graded, mutation score 57%");
});

test("touched files with no mutants score 100%", async (t) => {
  const ci = ciOf(t);
  ci.ran({
    grading: { ...ci.graded(6, GAP), files: [{ file: "src/poll.py", caught: 0, total: 0 }] },
  });
  assert.equal(await ci.shown(), "graded, mutation score 100%");
});

test("a review with fixes shows the grading of the commit it reviewed", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: ci.graded(8) });
  const { shop } = ci;
  shop.commit(BRANCH, { "src/poll.py": "poll_once()\n" });
  assert.equal((await published(shop, report({ fixed: [FIX] }))).end.detail, "fixed");
  assert.match(shop.comments[0] ?? "", /^\*\*Test grading:\*\* graded, mutation score 100%$/m);
});

test("a grading behind a hundred other runs of the commit is found", async (t) => {
  const ci = ciOf(t);
  for (let each = 0; each < 100; each++) ci.ran({ workflow: "ci.yml" });
  ci.ran({ grading: ci.graded(8) });
  assert.equal(await ci.shown(), "graded, mutation score 100%");
});

test("the hub's own grading counts too", async (t) => {
  const ci = ciOf(t);
  ci.ran({ workflow: "grade-tests-caller.yml", grading: ci.graded(8) });
  assert.equal(await ci.shown(), "graded, mutation score 100%");
});

test("a commit without code to grade has nothing to grade", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: { result: "nothing-to-grade", commit: ci.shop.head, reason: "no code" } });
  assert.equal(await ci.shown(), "nothing to grade");
});

test("a grading CI skipped keeps CI's reason, on one plain line", async (t) => {
  const ci = ciOf(t);
  const reason = "it took <b>too</b>\nlong";
  ci.ran({ grading: { result: "skipped", commit: ci.shop.head, reason } });
  assert.equal(await ci.shown(), "skipped, it took btoo/b long");
});

test("a grading CI refused as too big says why", async (t) => {
  const ci = ciOf(t);
  const reason = "80 Python lines, limit 72: split this PR";
  ci.ran({ grading: { result: "too-big", commit: ci.shop.head, reason } });
  assert.equal(await ci.shown(), "too big to grade, 80 Python lines, limit 72: split this PR");
});

test("a reason that names a local path isn't posted", async (t) => {
  const ci = ciOf(t);
  const reason = "no room in /Users/dev/tmp";
  ci.ran({ grading: { result: "skipped", commit: ci.shop.head, reason } });
  assert.equal(await ci.shown(), "skipped, its reason names a local path");
});

test("a grading CI is still making is skipped", async (t) => {
  const ci = ciOf(t);
  ci.ran({ unfinished: true });
  assert.equal(await ci.shown(), "skipped, CI hasn't finished grading");
});

test("a commit CI never graded is skipped", async (t) => {
  const ci = ciOf(t);
  ci.ran({ workflow: "ci.yml", unfinished: true });
  ci.ran({ commit: "0000000", grading: ci.graded(8) });
  ci.ran({});
  assert.equal(await ci.shown(), NONE);
});

test("a grading left by another workflow or another commit's run doesn't count", async (t) => {
  const ci = ciOf(t);
  const grading = ci.graded(8);
  ci.ran({ workflow: "ci.yml", grading });
  ci.ran({ commit: "0000000", of: ci.shop.head, grading });
  ci.ran({ of: "0000000", grading });
  assert.equal(await ci.shown(), NONE);
});

for (const [what, grading, file] of [
  ["isn't JSON", "{"],
  ["gives no reason for skipping", { result: "skipped", commit: "x", reason: " " }],
  ["lacks its file", {}, "other.json"],
] as const) {
  test(`a grading that ${what} is skipped`, async (t) => {
    const ci = ciOf(t);
    ci.ran({ grading, ...(file && { file }) });
    assert.equal(await ci.shown(), UNREADABLE);
  });
}

test("a grading of another commit is skipped", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: { ...ci.graded(8), commit: "0000000" } });
  assert.equal(await ci.shown(), "skipped, it graded another commit");
});

test("an expired grading is skipped", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: ci.graded(8), expired: true });
  assert.equal(await ci.shown(), "skipped, CI's grading has expired");
});

test("a commit graded more than once shows the latest grading", async (t) => {
  const ci = ciOf(t);
  ci.ran({ grading: ci.graded(1, GAP) });
  ci.ran({ grading: ci.graded(3, GAP) });
  ci.ran({ grading: ci.graded(8), expired: true });
  ci.ran({ unfinished: true });
  assert.equal(await ci.shown(), "graded, mutation score 75%");
});

test("a grading that can't be downloaded or listed doesn't stop the review", async (t) => {
  const undownloaded = ciOf(t);
  undownloaded.ran({ grading: undownloaded.graded(8) });
  undownloaded.shop.gh.failNext("HTTP 403: Forbidden");
  assert.equal(await undownloaded.shown(), "skipped, GitHub couldn't be read: HTTP 403: Forbidden");
  const unlisted = ciOf(t);
  unlisted.shop.refuse(/actions\/runs/);
  assert.equal(
    await unlisted.shown(),
    "skipped, GitHub couldn't be read: 403 Resource not accessible",
  );
});
