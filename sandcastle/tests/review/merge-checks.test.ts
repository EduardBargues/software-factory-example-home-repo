import assert from "node:assert/strict";
import { test } from "node:test";
import { OTHER_COMMIT, aMergeablePr, aReviewedPr } from "./merge-dsl.ts";

test("a fixed PR with nothing to grade merges", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "success");
  world.check("tests / gaps", "skipped");
  world.graded({ result: "nothing-to-grade" });
  const end = await world.merge("fixed");
  assert.equal(end.outcome, "merged");
  assert.equal(end.detail, "every condition is met, with nothing to grade");
});

test("ungraded tests never merge, and give the reason", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "success");
  world.check("tests / gaps", "success");
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.equal(end.detail, "its tests weren't graded: CI has no grading of this commit");
  assert.equal(world.pull.merged, false);
});

test("a failing required check never merges, and names it", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "failure");
  world.check("tests / gaps", "success");
  world.graded({ result: "graded", caught: 4, gaps: [] });
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.equal(end.detail, "a required check failed: brakes");
  assert.equal(world.pull.merged, false);
});

test("a failed review check never merges, and names it", async (t) => {
  const world = aMergeablePr(t);
  world.check("review / verdict", "failure");
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.equal(end.detail, "a required check failed: review / verdict");
  assert.equal(world.pull.merged, false);
});

test("the step waits for the review check, then merges", async (t) => {
  const world = aMergeablePr(t);
  world.check("review / verdict", null);
  world.onWait(() => world.check("review / verdict", "success"));
  assert.equal((await world.merge()).outcome, "merged");
  assert.deepEqual(world.waits, [60_000]);
});

test("a PR whose review check never comes is left to a human", async (t) => {
  const world = aMergeablePr(t);
  world.repository.checkRuns = (world.repository.checkRuns ?? []).filter(
    (run) => run.name !== "review / verdict",
  );
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.equal(end.detail, "the required checks didn't finish in 30 minutes, so a human merges");
});

test("every failing required check is named", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "failure");
  world.check("tests / gaps", "cancelled");
  world.graded({ result: "graded", caught: 4, gaps: [] });
  assert.equal((await world.merge()).detail, "a required check failed: brakes, tests / gaps");
});

test("ungraded tests are the reason even when a check failed too", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "failure");
  world.check("tests / gaps", "success");
  assert.equal(
    (await world.merge()).detail,
    "its tests weren't graded: CI has no grading of this commit",
  );
});

test("a rerun of a failed check counts, not the failure", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "failure");
  world.check("brakes", "success");
  world.check("tests / gaps", "success");
  world.check("tests / gaps", "failure", OTHER_COMMIT);
  world.graded({ result: "graded", caught: 4, gaps: [] });
  assert.equal((await world.merge()).outcome, "merged");
});

test("a neutral check passes", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "neutral");
  world.check("tests / gaps", "success");
  world.graded({ result: "graded", caught: 4, gaps: [] });
  assert.equal((await world.merge()).outcome, "merged");
});

test("the step waits for pending checks, then merges", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "success");
  world.onWait(() => {});
  world.onWait(() => {
    world.check("tests / gaps", "success");
    world.graded({ result: "graded", caught: 4, gaps: [] });
  });
  assert.equal((await world.merge()).outcome, "merged");
  assert.deepEqual(world.waits, [60_000, 60_000]);
});

test("checks still pending after 30 minutes leave the PR to a human", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "success");
  world.check("tests / gaps", null);
  world.graded({ result: "graded", caught: 4, gaps: [] });
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.equal(end.detail, "the required checks didn't finish in 30 minutes, so a human merges");
  assert.equal(world.waits.length, 30);
});

test("a push while the checks run is caught by the merge", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "success");
  world.check("tests / gaps", null);
  world.onWait(() => {
    world.check("tests / gaps", "success");
    world.graded({ result: "graded", caught: 4, gaps: [] });
    world.pull.headCommit = OTHER_COMMIT;
  });
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.equal(end.detail, "a new push came after the review");
  assert.equal(world.pull.merged, false);
});

test("GitHub's refusal to merge is the reason", async (t) => {
  const world = aMergeablePr(t);
  world.repository.mergeRefusal = { status: 405, message: "Required status check is expected" };
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.equal(end.detail, "GitHub refused the merge: 405 Required status check is expected");
  assert.match(world.prComments[0] ?? "", /^## Factory merge\n\nNot merged: GitHub refused/);
});

test("a merge whose comment fails still says it merged", async (t) => {
  const world = aMergeablePr(t);
  const original = world.github.fetch;
  world.github.fetch = async (input, init) =>
    init?.method === "POST" && String(input).endsWith("/comments")
      ? Response.json({ message: "Forbidden" }, { status: 403 })
      : original(input, init);
  const end = await world.merge();
  assert.equal(world.pull.merged, true);
  assert.equal(end.outcome, "failure");
  assert.equal(end.posted, true);
});

test("a merge GitHub can't process is left with its reason", async (t) => {
  const world = aMergeablePr(t);
  world.repository.mergeRefusal = { status: 422, message: "Base branch was modified" };
  assert.equal(
    (await world.merge()).detail,
    "GitHub refused the merge: 422 Base branch was modified",
  );
});

test("a merge GitHub fails on ends the step as a failure", async (t) => {
  const world = aMergeablePr(t);
  world.repository.mergeRefusal = { status: 403, message: "Resource not accessible" };
  const end = await world.merge();
  assert.deepEqual(end, {
    outcome: "failure",
    detail: "the merge step failed: 403 Resource not accessible",
    posted: false,
  });
});

test("a push after the review leaves the PR without waiting or merging", async (t) => {
  const world = aReviewedPr(t, { headCommit: OTHER_COMMIT });
  world.repository.mergeRefusal = { status: 405, message: "not tried" };
  assert.equal((await world.merge()).detail, "a new push came after the review");
  assert.deepEqual(world.waits, []);
});

test("a PR review left for changes isn't kept waiting for its checks", async (t) => {
  const world = aReviewedPr(t);
  assert.equal((await world.merge("changes-required")).detail, "review requires changes");
  assert.deepEqual(world.waits, []);
});
