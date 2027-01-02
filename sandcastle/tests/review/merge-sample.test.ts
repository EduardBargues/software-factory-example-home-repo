import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import { newIssue } from "../fakes/github.ts";
import { REPO, aMergeablePr } from "./merge-dsl.ts";

function afterFactoryMerges(t: TestContext, count: number, humanMerges = 0) {
  const world = aMergeablePr(t);
  const merged = (number: number, labels: string[]) =>
    newIssue({
      repo: REPO,
      number,
      title: "Earlier",
      isPullRequest: true,
      state: "closed",
      labels,
    });
  for (let i = 0; i < count; i++) world.github.issues.push(merged(1000 + i, ["factory-merged"]));
  for (let i = 0; i < humanMerges; i++) world.github.issues.push(merged(40 + i, []));
  world.prIssue.state = "closed";
  return world;
}

test("the tenth factory merge in a repo carries sample-me", async (t) => {
  const world = afterFactoryMerges(t, 9);
  assert.equal((await world.merge()).outcome, "merged");
  assert.deepEqual(world.prIssue.labels, ["factory-merged", "sample-me"]);
});

test("the nine factory merges before the tenth don't carry sample-me", async (t) => {
  for (let count = 0; count < 9; count++) {
    const world = afterFactoryMerges(t, count);
    await world.merge();
    assert.deepEqual(world.prIssue.labels, ["factory-merged"], `merge ${count + 1}`);
  }
});

test("the twentieth factory merge carries sample-me too", async (t) => {
  const world = afterFactoryMerges(t, 19);
  await world.merge();
  assert.deepEqual(world.prIssue.labels, ["factory-merged", "sample-me"]);
});

test("a human merge doesn't count toward the sample", async (t) => {
  const world = afterFactoryMerges(t, 6, 3);
  await world.merge();
  assert.deepEqual(world.prIssue.labels, ["factory-merged"]);
});

test("a closed issue labelled factory-merged isn't a factory merge", async (t) => {
  const world = afterFactoryMerges(t, 8);
  const issue = newIssue({ repo: REPO, number: 60, title: "Stray", state: "closed" });
  world.github.issues.push({ ...issue, labels: ["factory-merged"] });
  await world.merge();
  assert.deepEqual(world.prIssue.labels, ["factory-merged"]);
});

test("a PR the factory leaves for a human gets no label", async (t) => {
  const world = afterFactoryMerges(t, 9);
  assert.equal((await world.merge("changes-required")).outcome, "left");
  assert.deepEqual(world.prIssue.labels, []);
});

test("a merge GitHub won't label stays merged and says the label is missing", async (t) => {
  const world = afterFactoryMerges(t, 9);
  world.github.refusedLabel = "factory-merged";
  const end = await world.merge();
  assert.equal(end.outcome, "merged");
  assert.equal(world.pull.merged, true);
  assert.match(world.printed.join("\n"), /couldn't label the merge: .*Resource not accessible/);
});

test("a sample GitHub won't label still counts as a factory merge", async (t) => {
  const world = afterFactoryMerges(t, 9);
  world.github.refusedLabel = "sample-me";
  assert.equal((await world.merge()).outcome, "merged");
  assert.deepEqual(world.prIssue.labels, ["factory-merged"]);
  assert.match(world.printed.join("\n"), /couldn't label the merge/);
});

test("the eleventh factory merge doesn't carry sample-me", async (t) => {
  const world = afterFactoryMerges(t, 10);
  await world.merge();
  assert.deepEqual(world.prIssue.labels, ["factory-merged"]);
});

test("a merged PR GitHub doesn't list as closed yet still counts itself", async (t) => {
  const world = afterFactoryMerges(t, 9);
  world.prIssue.state = "open";
  await world.merge();
  assert.deepEqual(world.prIssue.labels, ["factory-merged", "sample-me"]);
});

test("the count reads every page of earlier factory merges", async (t) => {
  const world = afterFactoryMerges(t, 100);
  await world.merge();
  assert.deepEqual(world.prIssue.labels, ["factory-merged"]);
});

test("a merge GitHub refuses gets no label", async (t) => {
  const world = afterFactoryMerges(t, 9);
  world.repository.mergeRefusal = { status: 405, message: "Pull Request is not mergeable" };
  assert.equal((await world.merge()).outcome, "left");
  assert.deepEqual(world.prIssue.labels, []);
});

test("a merge whose review fixed the PR is labelled too", async (t) => {
  const world = afterFactoryMerges(t, 9);
  assert.equal((await world.merge("fixed")).outcome, "merged");
  assert.deepEqual(world.prIssue.labels, ["factory-merged", "sample-me"]);
});

test("a merge GitHub won't comment on is still labelled", async (t) => {
  const world = afterFactoryMerges(t, 9);
  world.github.refusesComments = true;
  assert.equal((await world.merge()).outcome, "failure");
  assert.equal(world.pull.merged, true);
  assert.deepEqual(world.prIssue.labels, ["factory-merged", "sample-me"]);
});
