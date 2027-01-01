import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { stageRetro } from "../../interface.ts";
import type { ExploreReport } from "../../interface.ts";
import {
  at,
  filesIn,
  missing,
  newStagedCycle,
  prepare,
  retroTicketOf,
  reviewRun,
  stage,
} from "./staging-dsl.ts";
import type { Cycle } from "./staging-dsl.ts";

const RUN_URL = "https://github.com/acme/shop/actions/runs/501";

const REPORT: ExploreReport = {
  request: "Skip closed issues\nin the poll.",
  where: [
    { path: "poll.py", note: "the filter" },
    { path: "poll.py:10-20", note: "the query" },
  ],
  blast_radius: { level: "medium", note: "two modules" },
  door: { type: "one-way", note: "a new label" },
  size: { prs: 2, note: "skips closed issues" },
  readiness: { ready: false, gaps: ["no acceptance criteria"] },
  risks: [],
  duplicates: [{ ticket: "#3", reason: "also skips issues" }],
  built: [],
  verdict: { value: "needs-a-human", reason: "It may duplicate #3." },
};

async function stageExplore(
  t: TestContext,
  change: (cycle: Cycle) => void = () => {},
  { ticket = 7, willPost = true, report = REPORT } = {},
) {
  const cycle = newStagedCycle();
  change(cycle);
  const { github, stagedFilesFolder, localRunsFolder } = prepare(t, cycle);
  const staging = await stageRetro(
    { kind: "explore", repo: "acme/shop", ticket, report, runUrl: RUN_URL, willPost },
    { github: github.fetch, stagedFilesFolder, localRunsFolder },
  );
  return { staging, files: filesIn(stagedFilesFolder) };
}

test("explore.md holds the whole explore report, each section a list", async (t) => {
  const { files } = await stageExplore(t);
  assert.equal(
    files?.["explore.md"],
    [
      "# Explore verdict: needs-a-human",
      "",
      `**Run:** ${RUN_URL} · **Ready:** no`,
      "",
      "## Reason",
      "- It may duplicate #3.",
      "",
      "## Request",
      "- Skip closed issues in the poll.",
      "",
      "## Gaps",
      "- no acceptance criteria",
      "",
      "## Risks / open questions",
      "None.",
      "",
      "## Possible duplicates",
      "- #3: also skips issues",
      "",
      "## Where",
      "- poll.py: the filter",
      "- poll.py:10-20: the query",
      "",
      "## Blast radius, door and size",
      "- blast radius medium: two modules",
      "- door one-way: a new label",
      "- 2 PRs: skips closed issues",
      "",
    ].join("\n"),
  );
});

test("explore.md says when explore found the ticket ready", async (t) => {
  const readiness = { ready: true, gaps: [] };
  const { files } = await stageExplore(t, undefined, { report: { ...REPORT, readiness } });
  assert.ok(files?.["explore.md"]?.includes(" · **Ready:** yes\n"), files?.["explore.md"]);
});

test("an explore-origin ticket file holds its parent spec", async (t) => {
  const { files } = await stageExplore(t, ({ ticket }) => {
    ticket.parent = { number: 5, title: "Spec: polling", body: "Poll less." };
  });
  assert.ok(files?.["ticket.md"]?.includes("## Parent #5: Spec: polling\n\nPoll less."));
});

test("an explore verdict on a ticket the repo doesn't have is refused", async (t) => {
  const { staging } = await stageExplore(t, undefined, { ticket: 404 });
  assert.deepEqual(staging, { kind: "refused", reason: "acme/shop has no ticket #404" });
});

test("a dry explore staging goes ahead when the explore run has an open retro ticket", async (t) => {
  const earlier = retroTicketOf(9, { body: `## Origin\n\n- Explore run: ${RUN_URL} (blocked)` });
  const change = (cycle: Cycle): void => {
    cycle.issues = [earlier];
  };
  assert.equal((await stageExplore(t, change, { willPost: false })).staging.kind, "staged");
  assert.equal((await stageExplore(t, change)).staging.kind, "refused");
});

test("explore staging stops when GitHub doesn't answer with the ticket's timeline", async (t) => {
  const { staging } = await stageExplore(t, (cycle) => {
    cycle.broken = { answer: "the timeline of ticket #7", how: "timeout" };
  });
  assert.deepEqual(staging, {
    kind: "unreadable",
    reason: "can't read the timeline of ticket #7: 504 Gateway Timeout",
  });
});

test("a review started as the PR closed is the cycle's", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.reviewRuns = [reviewRun(504, null, { createdAt: at("15:00") })];
  });
  assert.ok(staging.kind === "staged");
  assert.deepEqual(staging.cycle.missingRuns, [missing("review", "still-running")]);
});
