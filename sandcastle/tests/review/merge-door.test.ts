import assert from "node:assert/strict";
import { test } from "node:test";
import { runMergeStep } from "../../interface.ts";
import { newIssue } from "../fakes/github.ts";
import { HEAD, OTHER_COMMIT, REPO, aMergeablePr, aReviewedPr, exploreReport } from "./merge-dsl.ts";

const LEFT = "The PR stays as review left it, for a human.";
const UNAPPROVED = /one-way door no human approved/;

test("changes-required is left for a human and says so", async (t) => {
  const world = aMergeablePr(t);
  const end = await world.merge("changes-required");
  assert.deepEqual(end, { outcome: "left", detail: "review requires changes", posted: true });
  assert.equal(world.pull.merged, false);
  assert.deepEqual(world.prComments, [
    `## Factory merge\n\nNot merged: review requires changes. ${LEFT}`,
  ]);
  assert.deepEqual(world.printed, ["review requires changes"]);
  assert.deepEqual(world.waits, []);
});

test("a reviewed two-way door with green checks and graded tests is squash-merged", async (t) => {
  const world = aMergeablePr(t);
  assert.deepEqual(await world.merge(), {
    outcome: "merged",
    detail: "every condition is met",
    posted: true,
  });
  assert.deepEqual(world.pull.mergedWith, { sha: HEAD, merge_method: "squash" });
  assert.deepEqual(world.prComments, ["## Factory merge\n\nMerged: every condition is met."]);
  assert.deepEqual(world.printed, ["every condition is met"]);
  assert.deepEqual(world.waits, []);
});

test("an approved one-way door merges", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.push(exploreReport("one-way"));
  const end = await world.merge();
  assert.equal(end.outcome, "merged");
  assert.match(end.detail, /one-way door was approved/);
});

test("a one-way door whose PR says not approved is left", async (t) => {
  const world = aMergeablePr(t, { body: "**Door:** one-way; not approved" });
  world.ticket.actionsSay.push(exploreReport("one-way"));
  const end = await world.merge();
  assert.equal(end.outcome, "left");
  assert.match(end.detail, UNAPPROVED);
});

test("a one-way door explore sent to a human is left", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.push(exploreReport("one-way", "needs-a-human"));
  assert.match((await world.merge()).detail, UNAPPROVED);
});

test("only the latest explore report counts", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.splice(0, 1, exploreReport("one-way", "needs-a-human"));
  world.ticket.actionsSay.push("The next step: implement.", exploreReport("two-way"));
  assert.equal((await world.merge()).outcome, "merged");
});

test("an explore report from someone outside the repo doesn't count", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.splice(0);
  world.ticket.peopleSay.push(exploreReport("two-way"));
  assert.match((await world.merge()).detail, UNAPPROVED);
});

test("an explore report a repo owner posted from the local factory counts", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.splice(0);
  world.ticket.ownerSays.push(exploreReport("two-way"));
  assert.equal((await world.merge()).outcome, "merged");
});

test("a ticket never explored counts as an unapproved one-way door", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.splice(0);
  assert.match((await world.merge()).detail, UNAPPROVED);
});

test("a PR that closes no ticket counts as an unapproved one-way door", async (t) => {
  const world = aMergeablePr(t, { labels: [] });
  assert.match((await world.merge()).detail, UNAPPROVED);
});

test("a PR touching a protected path is left, and names it", async (t) => {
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
});

test("a push after the review leaves the PR", async (t) => {
  const world = aMergeablePr(t, { headCommit: OTHER_COMMIT });
  assert.equal((await world.merge()).detail, "a new push came after the review");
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

test("an explore report with Windows line ends counts", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.splice(0, 1, exploreReport("two-way").replaceAll("\n", "\r\n"));
  assert.equal((await world.merge()).outcome, "merged");
});

test("a Door line saying Not approved in any case is left", async (t) => {
  const world = aMergeablePr(t, { body: "## Merge Danger\n\n**Door:** one-way; Not Approved" });
  world.ticket.actionsSay.push(exploreReport("one-way"));
  assert.match((await world.merge()).detail, UNAPPROVED);
});

test("a comment after the explore report doesn't replace it", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.push("The next step: implement.");
  assert.equal((await world.merge()).outcome, "merged");
});

test("a comment with a door but no verdict isn't an explore report", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.splice(0, 1, exploreReport("one-way", "needs-a-human"));
  world.ticket.actionsSay.push("## Door\n**two-way** — a guess");
  assert.match((await world.merge()).detail, UNAPPROVED);
});

test("a two-way door merges on, whatever the PR's Door line says", async (t) => {
  const world = aMergeablePr(t, { body: "**Door:** one-way; not approved" });
  assert.equal((await world.merge()).outcome, "merged");
});

test("a PR GitHub doesn't know is left", async (t) => {
  const world = aMergeablePr(t);
  world.github.issues.push(
    newIssue({ repo: REPO, number: 10, title: "Gone", isPullRequest: true }),
  );
  const end = await runMergeStep(
    { pr: { repo: REPO, number: 10 }, head: HEAD, verdict: "fixed", ticket: null },
    { github: world.github.fetch, wait: async () => {}, print: () => {} },
  );
  assert.equal(end.detail, "the PR is no longer open");
});

for (const file of [
  ".github/workflows/ci.yml",
  ".pre-commit-config.yaml",
  "tools/pyproject.toml",
]) {
  test(`a PR changing ${file} is left`, async (t) => {
    const world = aMergeablePr(t, { files: [{ filename: file }] });
    assert.equal(
      (await world.merge()).detail,
      `it touches protected paths, which a human merges: ${file}`,
    );
  });
}

test("the root pyproject.toml isn't a protected path", async (t) => {
  const world = aMergeablePr(t, { files: [{ filename: "pyproject.toml" }] });
  assert.equal((await world.merge()).outcome, "merged");
});

for (const level of ["medium", "large"] as const) {
  test(`a reviewed two-way door with a ${level} blast radius is left`, async (t) => {
    const world = aReviewedPr(t);
    world.ticket.actionsSay.splice(0, 1, exploreReport("two-way", "easy-call", level));
    const end = await world.merge("fixed");
    assert.deepEqual(end, {
      outcome: "left",
      detail: `its blast radius is ${level}, so a human merges`,
      posted: true,
    });
    assert.equal(world.pull.merged, false);
    assert.equal(world.pull.draft ?? false, false);
    assert.deepEqual(world.prComments, [
      `## Factory merge\n\nNot merged: its blast radius is ${level}, so a human merges. ${LEFT}`,
    ]);
    assert.deepEqual(world.waits, []);
  });
}

test("an explore report with no blast radius leaves the PR", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.splice(0, 1, exploreReport("two-way", "easy-call", null));
  assert.equal(
    (await world.merge()).detail,
    "explore didn't class its blast radius, so a human merges",
  );
});

test("the blast radius comes from the latest explore report", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.push(exploreReport("two-way", "easy-call", "large"));
  assert.match((await world.merge()).detail, /blast radius is large/);
});

test("an approved one-way door with a medium blast radius is left", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.push(exploreReport("one-way", "easy-call", "medium"));
  assert.match((await world.merge()).detail, /blast radius is medium/);
});

test("a blast radius with Windows line ends counts", async (t) => {
  const world = aMergeablePr(t);
  const report = exploreReport("two-way", "easy-call", "medium").replaceAll("\n", "\r\n");
  world.ticket.actionsSay.splice(0, 1, report);
  assert.match((await world.merge()).detail, /blast radius is medium/);
});

test("a blast radius heading inside a line doesn't count", async (t) => {
  const world = aMergeablePr(t);
  const report = exploreReport("two-way", "easy-call", null).replace(
    "## Risks / open questions\n- none",
    "## Risks / open questions\n- a quoted ## Blast radius\n**small** — why",
  );
  assert.match(report, /a quoted ## Blast radius/);
  world.ticket.actionsSay.splice(0, 1, report);
  assert.match((await world.merge()).detail, /didn't class its blast radius/);
});

test("a newer explore report with no blast radius replaces a small one", async (t) => {
  const world = aMergeablePr(t);
  world.ticket.actionsSay.push(exploreReport("two-way", "easy-call", null));
  assert.match((await world.merge()).detail, /didn't class its blast radius/);
});

test("a blast radius level explore doesn't use counts as unclassed", async (t) => {
  const world = aMergeablePr(t);
  const report = exploreReport("two-way", "easy-call", "small").replace("**small**", "**tiny**");
  assert.match(report, /\*\*tiny\*\*/);
  world.ticket.actionsSay.splice(0, 1, report);
  assert.match((await world.merge()).detail, /didn't class its blast radius/);
});
