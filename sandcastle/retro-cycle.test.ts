import { test } from "node:test";
import assert from "node:assert/strict";
import {
  afterReview,
  cycleRuns,
  cycleTargets,
  renderPr,
  renderRunsIndex,
  renderTicket,
  ticketOf,
} from "./retro-cycle.ts";
import type { Artifact, Pr, Ticket, WorkflowRun } from "./retro-cycle.ts";

const REVIEW = "## Automated review (agent:review)\n\n## Fixed\nNothing.";

const pr = (): Pr => ({
  number: 144,
  title: "Read poll interval from the environment",
  body: "Closes #141",
  url: "https://github.com/acme/child/pull/144",
  state: "CLOSED",
  mergedAt: null,
  closedAt: "2026-12-23T15:09:28Z",
  headRefName: "agent/implement/issue-141",
  closingIssues: [],
  commits: [
    {
      oid: "62ce8170",
      headline: "Read poll interval",
      at: "2026-12-23T13:55:13Z",
      authors: ["software-factory"],
    },
    {
      oid: "57cf3cb0",
      headline: "fix: print interval",
      at: "2026-12-23T14:02:03Z",
      authors: ["software-factory"],
    },
    {
      oid: "9a9a9a9a",
      headline: "Rename the env var",
      at: "2026-12-23T14:30:00Z",
      authors: ["Dev Person"],
    },
  ],
  comments: [
    { author: "dev", body: REVIEW, at: "2026-12-23T14:02:33Z" },
    { author: "dev", body: "Closing: this was a smoke test.", at: "2026-12-23T15:09:00Z" },
  ],
  timeline: [{ event: "closed", at: "2026-12-23T15:09:28Z", actor: "dev" }],
});

const ticket = (): Ticket => ({
  number: 141,
  title: "The poll interval is set from the environment",
  body: "## What to build\nRead GRILL_POLL_INTERVAL_SECONDS.",
  state: "CLOSED",
  labels: ["verdict:easy-call"],
  timeline: [
    { event: "labeled", at: "2026-12-23T13:45:00Z", actor: "dev", label: "agent:explore" },
    { event: "unlabeled", at: "2026-12-23T13:47:00Z", actor: "bot", label: "agent:explore" },
    {
      event: "commented",
      at: "2026-12-23T13:46:56Z",
      actor: "bot",
      body: "✅ **easy-call** — ready",
    },
    {
      event: "cross-referenced",
      at: "2026-12-23T13:55:40Z",
      actor: "bot",
      source: "#144 Read poll interval",
    },
  ],
  edits: [{ at: "2026-12-23T13:40:00Z", editor: "dev", diff: "## What to build\nRead it." }],
  parent: { number: 98, title: "Spec: configurable polling" },
  parentBody: "The grilling thread decided seconds, not minutes.",
  subIssues: [],
  blockedBy: [],
  blocking: [{ number: 142, title: "Scratch: startup logs the interval", state: "CLOSED" }],
});

test("the ticket is the PR's closing issue, else the issue in its branch name", () => {
  assert.equal(ticketOf({ ...pr(), closingIssues: [141] }), 141);
  assert.equal(ticketOf(pr()), 141);
  assert.equal(ticketOf({ ...pr(), headRefName: "feature/x" }), null);
});

test("a human change after review shows up: its commits and comments, not the factory's", () => {
  const after = afterReview(pr());
  assert.equal(after.reviewAt, "2026-12-23T14:02:33Z");
  assert.deepEqual(
    after.commits.map((c) => c.oid),
    ["9a9a9a9a"],
  );
  assert.deepEqual(
    after.comments.map((c) => c.body),
    ["Closing: this was a smoke test."],
  );
});

test("a PR with no review report has no after-review activity", () => {
  const p = pr();
  p.comments = p.comments.slice(1);
  assert.deepEqual(afterReview(p), { reviewAt: null, report: null, commits: [], comments: [] });
});

test("the staged PR holds its outcome, review report and what the human did after review", () => {
  const md = renderPr(pr());
  assert.match(md, /^# PR #144: Read poll interval from the environment\n/);
  assert.match(md, /\*\*Outcome:\*\* closed without merging at 2026-12-23T15:09:28Z/);
  assert.match(md, /## Review report\n\n## Automated review/);
  assert.match(
    md,
    /## After review \(human\)\n\nCommits by commit date[^\n]*\n\n### Commits\n- 9a9a9a9a 2026-12-23T14:30:00Z Dev Person: Rename the env var\n/,
  );
  assert.match(md, /### Comments\n- 2026-12-23T15:09:00Z dev: Closing: this was a smoke test\.\n/);
  assert.match(md, /## Timeline\n- 2026-12-23T15:09:28Z closed by dev\n/);
});

test("the staged ticket holds its edits, label changes, comments, links and its spec", () => {
  const md = renderTicket(ticket());
  assert.match(md, /^# Ticket #141: The poll interval is set from the environment\n/);
  assert.match(md, /- 2026-12-23T13:45:00Z labeled agent:explore by dev\n/);
  assert.match(md, /- 2026-12-23T13:47:00Z unlabeled agent:explore by bot\n/);
  assert.match(md, /- 2026-12-23T13:46:56Z commented by bot\n {2}> ✅ \*\*easy-call\*\* — ready\n/);
  assert.match(md, /- 2026-12-23T13:55:40Z cross-referenced by bot from #144 Read poll interval\n/);
  assert.match(
    md,
    /## Body edits\n\n### 2026-12-23T13:40:00Z by dev \(body as of this edit\)\n\n## What to build\nRead it\./,
  );
  assert.match(md, /- Blocking: #142 Scratch: startup logs the interval \(CLOSED\)/);
  assert.match(md, /## Parent #98: Spec: configurable polling\n\nThe grilling thread decided/);
});

const art = (name: string, expired = false): Artifact => ({
  id: 1,
  name,
  expired,
  runId: Number(name.split("-")[3]),
});
const wr = (task: WorkflowRun["task"], id: number, conclusion = "success"): WorkflowRun => ({
  task,
  id,
  conclusion,
});

test("every kept run of the cycle is staged in run order, including every explore run", () => {
  const { kept, missing } = cycleRuns({
    ticket: 141,
    pr: 144,
    artifacts: [
      art("run-review-144-103-1"),
      art("run-implement-141-102-1"),
      art("run-explore-141-101-1"),
      art("run-explore-141-100-1"),
      art("run-explore-139-104-1"),
      art("run-review-141-105-1"),
    ],
    workflowRuns: [wr("explore", 100), wr("explore", 101), wr("implement", 102), wr("review", 103)],
    local: [],
  });
  assert.deepEqual(
    kept.map((a) => a.name),
    [
      "run-explore-141-100-1",
      "run-explore-141-101-1",
      "run-implement-141-102-1",
      "run-review-144-103-1",
    ],
  );
  assert.deepEqual(missing, []);
});

test("a missing or expired run is named, and the cycle still stages", () => {
  const { kept, missing } = cycleRuns({
    ticket: 141,
    pr: 144,
    artifacts: [art("run-explore-141-100-1", true), art("run-review-144-103-1")],
    workflowRuns: [wr("explore", 100), wr("implement", 102, "failure"), wr("review", 103)],
    local: [],
  });
  assert.deepEqual(
    kept.map((a) => a.name),
    ["run-review-144-103-1"],
  );
  assert.deepEqual(missing, [
    "run-explore-141-100-1: the artifact expired",
    "implement run 102 (failure): no kept artifact (the agent may not have run)",
  ]);
});

test("a task with no cloud or local run at all is named as missing", () => {
  const { missing } = cycleRuns({
    ticket: 141,
    pr: 144,
    artifacts: [art("run-implement-141-102-1")],
    workflowRuns: [wr("implement", 102)],
    local: ["run-review-144-2026-12-23T14-00-00-000Z.json"],
  });
  assert.deepEqual(missing, ["explore: no run found for #141"]);
});

test("the runs index lists kept, local and missing runs", () => {
  const md = renderRunsIndex({
    kept: [art("run-review-144-103-1")],
    local: [
      { summary: "run-explore-141-x.json", transcript: "run-explore-141-x.jsonl" },
      { summary: "run-explore-141-y.json", transcript: null },
    ],
    missing: ["explore: no run found for #141"],
  });
  assert.equal(
    md,
    [
      "# Runs of this cycle",
      "",
      "Each kept run is a folder under `runs/` with its run summary and trimmed transcript (ADR-0015). Each local run is the same pair of files under `runs/local/`.",
      "",
      "## Kept cloud runs",
      "- runs/run-review-144-103-1/",
      "",
      "## Local runs",
      "- runs/local/run-explore-141-x.json · runs/local/run-explore-141-x.jsonl",
      "- runs/local/run-explore-141-y.json · no transcript kept",
      "",
      "## Missing runs",
      "- explore: no run found for #141",
      "",
    ].join("\n"),
  );
});

test("a human commit between two reviews counts as after review; the report is the latest", () => {
  const p = pr();
  p.comments.push({ author: "dev", body: `${REVIEW}\nSecond pass.`, at: "2026-12-23T14:40:00Z" });
  const after = afterReview(p);
  assert.equal(after.reviewAt, "2026-12-23T14:02:33Z");
  assert.deepEqual(
    after.commits.map((c) => c.oid),
    ["9a9a9a9a"],
  );
  assert.match(after.report ?? "", /Second pass\.$/);
});

test("with no ticket, only the PR's review runs are looked for", () => {
  assert.deepEqual(cycleTargets(null, 144), [
    { task: "review", target: 144, prefix: "run-review-144-" },
  ]);
  const { missing } = cycleRuns({
    ticket: null,
    pr: 144,
    artifacts: [],
    workflowRuns: [],
    local: [],
  });
  assert.deepEqual(missing, ["review: no run found for #144"]);
});
