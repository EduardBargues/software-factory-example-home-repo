import assert from "node:assert/strict";
import { test } from "node:test";
import { runMergeStep } from "../../interface.ts";
import { HEAD, OTHER_COMMIT, REPO, aMergeablePr, aReviewedPr, exploreReport } from "./merge-dsl.ts";

const LEFT = "The PR stays as review left it, for a human.";

test("a reviewed two-way door with green checks and graded tests is squash-merged", async (t) => {
  const world = aMergeablePr(t);
  assert.deepEqual(await world.merge(), {
    outcome: "merged",
    detail: "every condition is met",
    posted: true,
  });
  assert.deepEqual(world.pull.mergedWith, { sha: HEAD, merge_method: "squash" });
  assert.deepEqual(world.prComments, ["## Factory merge\n\nMerged: every condition is met."]);
});

test("a fixed PR with nothing to grade merges", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "success");
  world.check("tests / gaps", "skipped");
  world.graded({ result: "nothing-to-grade" });
  const end = await world.merge("fixed");
  assert.equal(end.outcome, "merged");
  assert.equal(end.detail, "every condition is met, with nothing to grade");
});

test("changes-required is left for a human and says so", async (t) => {
  const world = aMergeablePr(t);
  const end = await world.merge("changes-required");
  assert.deepEqual(end, { outcome: "left", detail: "review requires changes", posted: true });
  assert.equal(world.pull.merged, false);
  assert.deepEqual(world.prComments, [
    `## Factory merge\n\nNot merged: review requires changes. ${LEFT}`,
  ]);
  assert.deepEqual(world.waits, []);
});

test("an approved one-way door merges", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.comments.push(exploreReport("one-way"));
  const end = await world.merge();
  assert.equal(end.outcome, "merged");
  assert.match(end.detail, /one-way door was approved/);
});

const UNAPPROVED = /one-way door no human approved/;

test("a one-way door whose PR says not approved never merges", async (t) => {
  const world = aMergeablePr(t, { body: "**Door:** one-way; not approved\n\nCloses #7" });
  world.ticket.comments.push(exploreReport("one-way"));
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.match(end.detail, UNAPPROVED);
  assert.equal(world.pull.merged, false);
});

test("a one-way door explore sent to a human never merges", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.comments.push(exploreReport("one-way", "needs-a-human"));
  assert.match((await world.merge()).detail, UNAPPROVED);
  assert.equal(world.pull.merged, false);
});

test("only the latest explore report counts", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.comments.splice(0, 1, exploreReport("one-way", "needs-a-human"));
  world.ticket.comments.push("The next step: implement.", exploreReport("two-way"));
  assert.equal((await world.merge()).outcome, "merged");
});

test("an explore report from someone outside the repo doesn't count", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.comments.splice(0);
  world.ticket.peopleSay.push(exploreReport("two-way"));
  assert.match((await world.merge()).detail, UNAPPROVED);
});

test("an explore report a repo owner posted from the local factory counts", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.comments.splice(0);
  world.ticket.ownerSays.push(exploreReport("two-way"));
  assert.equal((await world.merge()).outcome, "merged");
});

test("a ticket never explored counts as an unapproved one-way door", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.comments.splice(0);
  assert.match((await world.merge()).detail, UNAPPROVED);
});

test("a PR that closes no ticket counts as an unapproved one-way door", async (t) => {
  const world = aMergeablePr(t, { closes: [] });
  assert.match((await world.merge()).detail, UNAPPROVED);
});

test("a PR that closes several tickets counts as an unapproved one-way door", async (t) => {
  const other = { repo: REPO, number: 8, title: "Other", body: "" };
  const world = aMergeablePr(t, {
    closes: [{ repo: REPO, number: 7, title: "Poll once", body: "Once." }, other],
  });
  assert.match((await world.merge()).detail, UNAPPROVED);
});

test("a PR touching a protected path never merges, and names it", async (t) => {
  const world = aMergeablePr(t, {
    files: [
      { filename: "src/poll.py" },
      { filename: "ci/brakes.yml", previous_filename: ".github/workflows/ci.yml" },
    ],
  });
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.equal(
    end.detail,
    "it touches protected paths, which a human merges: .github/workflows/ci.yml",
  );
  assert.equal(world.pull.merged, false);
});

test("ungraded tests never merge, and give the reason", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "success");
  world.check("tests / gaps", "success");
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.equal(end.detail, "its tests weren't graded: CI has no grading of this commit");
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

test("a rerun of a failed check counts, not the failure", async (t) => {
  const world = aReviewedPr(t);
  world.check("brakes", "failure");
  world.check("brakes", "success");
  world.check("tests / gaps", "success");
  world.check("tests / gaps", "failure", OTHER_COMMIT);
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

test("a push after the review leaves the PR", async (t) => {
  const world = aMergeablePr(t, { headCommit: OTHER_COMMIT });
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.equal(end.detail, "a new push came after the review");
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

test("a closed PR is left as it is", async (t) => {
  const world = aMergeablePr(t, { state: "closed", closedAt: "2026-12-31T00:00:00Z" });
  assert.equal((await world.merge()).detail, "the PR is no longer open");
});

test("GitHub failing to answer ends the step as a failure", async (t) => {
  const world = aMergeablePr(t);
  world.github.outage = { status: 403, message: "Resource not accessible" };
  const request = { pr: { repo: REPO, number: 9 }, head: HEAD, verdict: "fixed" as const };
  const failed = await runMergeStep(
    { ...request, ticket: null },
    { github: world.github.fetch, wait: async () => {}, print: () => {} },
  );
  assert.deepEqual(failed, {
    outcome: "failure",
    detail: "the merge step failed: 403 Resource not accessible",
    posted: false,
  });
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

test("the request is read from the step's arguments", async (t) => {
  const world = aReviewedPr(t);
  assert.deepEqual(await world.read(), {
    pr: { repo: REPO, number: 9 },
    head: HEAD,
    verdict: "good-as-is",
    ticket: { repo: REPO, number: 7 },
  });
  const refusals: [string[], RegExp][] = [
    [[REPO, "9", HEAD], /^usage: merge/],
    [["shop", "9", HEAD, "fixed"], /not an owner\/name/],
    [[REPO, "0", HEAD, "fixed"], /not a PR number/],
    [[REPO, "9", "abc", "fixed"], /not a commit/],
    [[REPO, "9", HEAD, "great"], /not a review verdict/],
  ];
  for (const [args, refusal] of refusals) {
    const read = await world.read(args);
    assert.ok("refused" in read && refusal.test(read.refused), JSON.stringify(read));
  }
});

test("a ticket in another repo isn't the PR's ticket", async (t) => {
  const world = aReviewedPr(t, {
    closes: [{ repo: "acme/other", number: 7, title: "Poll once", body: "Once." }],
  });
  const read = await world.read();
  assert.ok(!("refused" in read) && read.ticket === null);
});

test("a ticket that can't be read refuses the step", async (t) => {
  const world = aReviewedPr(t);
  world.github.outage = { status: 403, message: "Resource not accessible" };
  const read = await world.read();
  assert.ok("refused" in read && /can't read the ticket PR #9 closes/.test(read.refused));
});
