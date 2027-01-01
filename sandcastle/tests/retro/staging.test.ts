import { test } from "node:test";
import assert from "node:assert/strict";
import type { RetroStaging, StagedRetroCycle } from "../../interface.ts";
import {
  at,
  commented,
  committed,
  keptRun,
  missing,
  newTicket,
  reviewComment,
  reviewRun,
  stage,
} from "./staging-dsl.ts";
import type { Cycle } from "./staging-dsl.ts";

const CLOSES_7 = "closes-ticket:7";
const CLOSES_8 = "closes-ticket:8";

const EVERY_ANSWER = [
  "PR #9",
  "the open retro issues",
  "the timeline of PR #9",
  "the review comments of PR #9",
  "ticket #7",
  "the timeline of ticket #7",
  "the kept runs",
  "the review runs",
  "the diff of PR #9",
];

const refused = (reason: string): object => ({
  staging: { kind: "refused", reason },
  files: undefined,
});

const unreadable = (reason: string): object => ({
  staging: { kind: "unreadable", reason },
  files: undefined,
});

const cycleIn = (staging: RetroStaging): StagedRetroCycle => {
  assert.ok(staging.kind === "staged", JSON.stringify(staging));
  return staging.cycle;
};

const prOriginOf = (staging: RetroStaging) => {
  const { origin } = cycleIn(staging);
  assert.ok(origin.kind === "pr", JSON.stringify(origin));
  return origin;
};

const prDiffOf = (staging: RetroStaging) => prOriginOf(staging).prDiff;

const prOf = (staging: RetroStaging) => prOriginOf(staging).pr;

const ticketIn = (staging: RetroStaging): object => cycleIn(staging).ticket;

const assertHolds = (text: string | undefined, ...expected: string[]): void => {
  for (const each of expected) assert.ok(text?.includes(each), `${each}\n\nis not in\n\n${text}`);
};

test("a merged PR's files hold the PR, its ticket and what the human did after review", async (t) => {
  const { staging, files } = await stage(t, ({ pull }) => {
    pull.commits = [
      { by: "software-factory", at: at("13:00"), headline: "Skip closed issues" },
      { by: "software-factory", at: at("14:10"), headline: "Rebase" },
      { by: "Ada", at: at("14:30"), headline: "Rename the setting", helpedBy: "claude" },
    ];
    pull.timeline = [
      committed("software-factory", "13:00"),
      commented("ada", "13:30", "Looks close"),
      commented("software-factory[bot]", "14:00", "## Automated review\n\nNothing to fix."),
      committed("software-factory", "14:10"),
      committed("Ada", "14:30"),
      commented("ada", "14:40", "Merging"),
    ];
    pull.reviewComments = [reviewComment("ada", "14:20", { path: "poll.py", body: "Rename it" })];
  });
  assert.deepEqual(staging, {
    kind: "staged",
    cycle: {
      repo: "acme/shop",
      ticket: { number: 7, title: "Poll skips closed issues" },
      origin: {
        kind: "pr",
        pr: {
          number: 9,
          title: "Skip closed issues",
          url: "https://github.com/acme/shop/pull/9",
          outcome: "merged",
        },
        prDiff: "staged",
      },
      keptCloudRuns: [
        {
          artifactName: "run-explore-7-501-1",
          workflowRunUrl: "https://github.com/acme/shop/actions/runs/501",
          artifactUrl: "https://github.com/acme/shop/actions/runs/501/artifacts/5010",
        },
        {
          artifactName: "run-implement-7-502-1",
          workflowRunUrl: "https://github.com/acme/shop/actions/runs/502",
          artifactUrl: "https://github.com/acme/shop/actions/runs/502/artifacts/5020",
        },
        {
          artifactName: "run-review-9-503-1",
          workflowRunUrl: "https://github.com/acme/shop/actions/runs/503",
          artifactUrl: "https://github.com/acme/shop/actions/runs/503/artifacts/5030",
        },
      ],
      localRunSummaryFiles: [],
      missingRuns: [],
    },
  });
  assertHolds(files?.["ticket.md"], "# Ticket #7: Poll skips closed issues");
  assertHolds(
    files?.["pr.md"],
    "# PR #9: Skip closed issues",
    "**Branch:** agent/implement/issue-7 · **Outcome:** merged at 2026-12-23T15:00:00Z",
    "## Body\n\nThe poll skips them.",
    "## Review report\n\n## Automated review\n\nNothing to fix.",
    [
      "### Commits",
      "- cccccccc 2026-12-23T14:30:00Z Ada, claude: Rename the setting",
      "",
      "### Comments",
      "- 2026-12-23T14:20:00Z ada: On poll.py: Rename it",
      "- 2026-12-23T14:40:00Z ada: Merging",
      "",
      "## Comments",
      "- 2026-12-23T13:30:00Z ada: Looks close",
      "- 2026-12-23T14:20:00Z ada: On poll.py: Rename it",
      "- 2026-12-23T14:40:00Z ada: Merging",
      "",
      "## Timeline",
      "- 2026-12-23T13:00:00Z committed by software-factory",
      "- 2026-12-23T14:10:00Z committed by software-factory",
      "- 2026-12-23T14:30:00Z committed by Ada",
      "",
    ].join("\n"),
  );
});

test("a cycle's kept runs are staged, each with its summary and transcript", async (t) => {
  const { staging, files } = await stage(t, (cycle) => {
    cycle.keptRuns = [
      keptRun("run-review-9-503-1", { files: { "run-summary.json": "the review" } }),
      keptRun("run-implement-7-502-1"),
      keptRun("run-explore-7-501-2", {
        files: { "run-summary.json": "the exploration", "transcript.jsonl": "every turn" },
      }),
      keptRun("run-explore-9-601-1"),
      keptRun("run-explore-77-602-1"),
      keptRun("run-review-7-603-1"),
      keptRun("run-retro-9-604-1"),
      keptRun("run-explore-7-605-1-logs"),
      keptRun("run-explore-7-old-606-1"),
    ];
  });
  const { keptCloudRuns, missingRuns, localRunSummaryFiles } = cycleIn(staging);
  assert.deepEqual(
    keptCloudRuns.map(({ artifactName }) => artifactName),
    ["run-explore-7-501-2", "run-implement-7-502-1", "run-review-9-503-1"],
  );
  assert.deepEqual(keptCloudRuns[0], {
    artifactName: "run-explore-7-501-2",
    workflowRunUrl: "https://github.com/acme/shop/actions/runs/501",
    artifactUrl: "https://github.com/acme/shop/actions/runs/501/artifacts/5010",
  });
  assert.deepEqual([missingRuns, localRunSummaryFiles], [[], []]);
  assert.equal(files?.["runs/run-explore-7-501-2/run-summary.json"], "the exploration");
  assert.equal(files?.["runs/run-explore-7-501-2/transcript.jsonl"], "every turn");
  assert.equal(files?.["runs/run-review-9-503-1/run-summary.json"], "the review");
  assertHolds(
    files?.["runs.md"],
    [
      "## Kept cloud runs",
      "- runs/run-explore-7-501-2/",
      "- runs/run-implement-7-502-1/",
      "- runs/run-review-9-503-1/",
      "",
      "## Local runs",
      "None.",
      "",
      "## Missing runs",
      "None.",
      "",
    ].join("\n"),
  );
});

test("kept runs are listed in the order they ran, whatever their task", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.keptRuns = [
      keptRun("run-explore-7-504-1"),
      { ...keptRun("run-review-9-503-2"), id: 5031 },
      keptRun("run-review-9-503-1"),
      keptRun("run-explore-7-501-10"),
    ];
  });
  assert.deepEqual(
    cycleIn(staging).keptCloudRuns.map(({ artifactName }) => artifactName),
    ["run-explore-7-501-10", "run-review-9-503-1", "run-review-9-503-2", "run-explore-7-504-1"],
  );
});

test("a repo without a review workflow has no review running", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.keptRuns = [keptRun("run-explore-7-501-1"), keptRun("run-implement-7-502-1")];
    cycle.workflows = [];
    cycle.reviewRuns = [];
  });
  assert.deepEqual(cycleIn(staging).missingRuns, [missing("review", "none-kept")]);
});

test("kept runs are found on every page of the list", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    const others = Array.from({ length: 100 }, (_, i) => keptRun(`run-explore-8-${900 + i}-1`));
    cycle.keptRuns = [...others, keptRun("run-explore-7-501-1")];
  });
  assert.equal(cycleIn(staging).keptCloudRuns[0]?.artifactName, "run-explore-7-501-1");
});

test("the cycle's local runs are staged, with or without a transcript", async (t) => {
  const { staging, files } = await stage(t, (cycle) => {
    cycle.keptRuns = [];
    cycle.localRuns = {
      "run-explore-7-2026-12-23T10-00-00-000Z.json": "the exploration",
      "run-explore-7-2026-12-23T10-00-00-000Z.jsonl": "every turn",
      "run-review-9-2026-12-23T14-00-00-000Z.json": "the review",
      "run-explore-77-2026-12-23T10-00-00-000Z.json": "another ticket's",
      "run-review-7-2026-12-23T10-00-00-000Z.json": "another PR's",
      "agent.log": "noise",
    };
  });
  assert.deepEqual(cycleIn(staging).localRunSummaryFiles, [
    "run-explore-7-2026-12-23T10-00-00-000Z.json",
    "run-review-9-2026-12-23T14-00-00-000Z.json",
  ]);
  assert.deepEqual(cycleIn(staging).missingRuns, [missing("implement", "none-kept")]);
  assert.deepEqual(
    Object.entries(files ?? {})
      .filter(([name]) => name.startsWith("runs/"))
      .toSorted(),
    [
      ["runs/local/run-explore-7-2026-12-23T10-00-00-000Z.json", "the exploration"],
      ["runs/local/run-explore-7-2026-12-23T10-00-00-000Z.jsonl", "every turn"],
      ["runs/local/run-review-9-2026-12-23T14-00-00-000Z.json", "the review"],
    ],
  );
  assertHolds(
    files?.["runs.md"],
    "run-explore-7-2026-12-23T10-00-00-000Z.json · runs/local/run-explore-7-2026-12-23T10-00-00-000Z.jsonl",
    "run-review-9-2026-12-23T14-00-00-000Z.json · no transcript kept",
    "## Missing runs\n- implement: no run was kept\n",
  );
});

test("a cycle with no kept run, in the cloud or locally, is refused", async (t) => {
  const staged = await stage(t, (cycle) => {
    cycle.keptRuns = [keptRun("run-explore-7-501-1", { expired: true })];
    cycle.reviewRuns = [reviewRun(503, null)];
    cycle.localRuns = {};
  });
  const reason =
    "PR #9's cycle has no kept run, in the cloud or locally: explore: a kept run expired, implement: no run was kept, review: still running";
  assert.deepEqual(staged, refused(reason));
});

test("a run whose artifact expired is listed as expired, and the others are staged", async (t) => {
  const { staging, files } = await stage(t, (cycle) => {
    cycle.keptRuns = [
      keptRun("run-explore-7-499-1", { expired: true }),
      keptRun("run-explore-7-500-1", { expired: true }),
      keptRun("run-explore-7-501-1"),
      keptRun("run-implement-7-502-1", { expired: true }),
      keptRun("run-review-9-503-1"),
    ];
  });
  const { keptCloudRuns, missingRuns } = cycleIn(staging);
  assert.deepEqual(
    keptCloudRuns.map(({ artifactName }) => artifactName),
    ["run-explore-7-501-1", "run-review-9-503-1"],
  );
  assert.deepEqual(missingRuns, [missing("explore", "expired"), missing("implement", "expired")]);
  assertHolds(
    files?.["runs.md"],
    "- explore: a kept run expired\n- implement: a kept run expired\n",
  );
});

test("a task that kept no artifact is listed as having none", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.keptRuns = [keptRun("run-explore-7-501-1")];
  });
  assert.deepEqual(cycleIn(staging).missingRuns, [
    missing("implement", "none-kept"),
    missing("review", "none-kept"),
  ]);
});

test("a review that is still running is listed, and the rest is staged", async (t) => {
  const { staging, files } = await stage(t, (cycle) => {
    cycle.keptRuns = [keptRun("run-explore-7-501-1"), keptRun("run-implement-7-502-1")];
    cycle.reviewRuns = [reviewRun(503, null)];
  });
  assert.deepEqual(cycleIn(staging).missingRuns, [missing("review", "still-running")]);
  assertHolds(files?.["runs.md"], "## Missing runs\n- review: still running\n");
});

test("a second attempt still running is listed next to the first one's kept run", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.reviewRuns = [reviewRun(503, null, { attempt: 2 })];
  });
  const { keptCloudRuns, missingRuns } = cycleIn(staging);
  assert.equal(keptCloudRuns.at(-1)?.artifactName, "run-review-9-503-1");
  assert.deepEqual(missingRuns, [missing("review", "still-running")]);
});

test("a review that already kept its run is not listed as still running", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.reviewRuns = [reviewRun(503, null)];
  });
  assert.deepEqual(cycleIn(staging).missingRuns, []);
});

test("a review running on another branch is not the cycle's", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.reviewRuns = [reviewRun(504, null, { branch: "agent/implement/issue-8" })];
  });
  assert.deepEqual(cycleIn(staging).missingRuns, []);
});

test("a review started after the PR closed is not the cycle's", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.reviewRuns = [reviewRun(504, null, { createdAt: at("15:01") })];
  });
  assert.deepEqual(cycleIn(staging).missingRuns, []);
});

test("a kept run that GitHub lists twice is staged once", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.keptRuns = [keptRun("run-explore-7-501-1"), keptRun("run-explore-7-501-1")];
  });
  assert.equal(cycleIn(staging).keptCloudRuns.length, 1);
});

test("staging that stops leaves no file of an earlier cycle", async (t) => {
  const change = ({ pull }: Cycle): void => {
    pull.closedAt = null;
  };
  const { files } = await stage(t, change, { stageHolds: { "old.patch": "an earlier diff" } });
  assert.equal(files, undefined);
});

test("the PR's diff is staged", async (t) => {
  const { staging, files } = await stage(t, ({ pull }) => {
    pull.diff = "diff --git a/poll.py b/poll.py\n-every\n+open\n";
  });
  assert.equal(prDiffOf(staging), "staged");
  assert.equal(files?.["diff.patch"], "diff --git a/poll.py b/poll.py\n-every\n+open\n");
});

test("a diff GitHub refuses as too large is not staged, and its file says so", async (t) => {
  const { staging, files } = await stage(t, ({ pull }) => {
    pull.diff = { tooLargeMessage: "Sorry, the diff exceeded the maximum number of files (300)." };
  });
  assert.equal(prDiffOf(staging), "too-large");
  assert.equal(
    files?.["diff.patch"],
    "No diff: GitHub refuses to send it because it is too large.\n",
  );
});

test("a kept run is staged whole when its first download fails half way", async (t) => {
  const { staging, files } = await stage(t, (cycle) => {
    cycle.downloadFailures = [
      { message: "HTTP 503: try again", halfWrittenFile: "run-summary.json" },
    ];
  });
  assert.equal(staging.kind, "staged");
  assert.equal(files?.["runs/run-explore-7-501-1/run-summary.json"], "{}");
});

for (const message of [
  "HTTP 500: Internal Server Error",
  "error connecting to api.github.com",
  'Get "https://api.github.com/repos/acme/shop/actions/artifacts/5010/zip": EOF',
]) {
  test(`a kept run is staged when its first download fails with ${message}`, async (t) => {
    const { staging } = await stage(t, (cycle) => {
      cycle.downloadFailures = [{ message }];
    });
    assert.equal(staging.kind, "staged");
  });
}

test("staging stops when a kept run can't be downloaded, naming it", async (t) => {
  const staged = await stage(t, (cycle) => {
    cycle.downloadFailures = [{ message: "HTTP 403: Forbidden" }];
  });
  assert.deepEqual(staged, unreadable("can't read run-explore-7-501-1: HTTP 403: Forbidden"));
});

test("a closed PR's file says it was not merged", async (t) => {
  const { staging, files } = await stage(t, ({ pull }) => {
    pull.state = "CLOSED";
  });
  assert.equal(prOf(staging).outcome, "closed");
  assertHolds(files?.["pr.md"], "**Outcome:** closed without merging at 2026-12-23T15:00:00Z");
});

test("a ticket's file holds its edits, labels, comments, links and parent", async (t) => {
  const { files } = await stage(t, ({ ticket }) => {
    const byAda = { actor: { login: "ada" } };
    Object.assign(ticket, {
      labels: ["retro", "effort:S"],
      edits: [{ by: "ada", at: at("09:00"), body: "Skip some." }],
      parent: { number: 5, title: "Spec: polling", body: "Poll less." },
      subIssues: [{ number: 11, title: "Skip drafts", state: "OPEN" }],
      blockedBy: [{ number: 6, title: "Poll each repo once", state: "CLOSED" }],
      blocking: [{ number: 12, title: "Poll faster", state: "OPEN" }],
      timeline: [
        { event: "labeled", ...byAda, created_at: at("10:00"), label: { name: "agent:explore" } },
        commented("ada", "10:05", "Ready"),
        {
          event: "cross-referenced",
          ...byAda,
          created_at: at("10:10"),
          source: { type: "issue", issue: { number: 9, title: "Skip closed issues" } },
        },
      ],
    });
  });
  assertHolds(
    files?.["ticket.md"],
    "**State:** CLOSED · **Labels:** retro, effort:S",
    "## Body\n\nSkip them.",
    "- Parent: #5 Spec: polling\n",
    "- Sub-issue: #11 Skip drafts (OPEN)",
    "- Blocked by: #6 Poll each repo once (CLOSED)",
    "- Blocking: #12 Poll faster (OPEN)",
    "- 2026-12-23T10:00:00Z labeled agent:explore by ada",
    "- 2026-12-23T10:05:00Z commented by ada\n  > Ready",
    "- 2026-12-23T10:10:00Z cross-referenced by ada from #9 Skip closed issues",
    "### 2026-12-23T09:00:00Z by ada (body as of this edit)\n\nSkip some.",
    "## Parent #5: Spec: polling\n\nPoll less.",
  );
});

test("a PR that was never reviewed shows nothing as done after review", async (t) => {
  const { files } = await stage(t, ({ pull }) => {
    pull.timeline = [commented("ada", "14:40", "Merging")];
  });
  assertHolds(
    files?.["pr.md"],
    "## Review report\n\nNo review report found on this PR.",
    "### Commits\nNone.\n\n### Comments\nNone.\n",
  );
});

test("what a deleted account wrote is still staged", async (t) => {
  const { files } = await stage(t, ({ pull, ticket }) => {
    ticket.edits = [{ by: null, at: at("09:00"), body: "Skip some." }];
    pull.reviewComments = [reviewComment(null, "14:20", { path: "poll.py", body: "Rename it" })];
  });
  assertHolds(files?.["ticket.md"], "### 2026-12-23T09:00:00Z by ? (body as of this edit)");
  assertHolds(files?.["pr.md"], "- 2026-12-23T14:20:00Z ?: On poll.py: Rename it");
});

test("a timeline longer than one page is staged whole", async (t) => {
  const { files } = await stage(t, ({ ticket }) => {
    ticket.timeline = Array.from({ length: 101 }, (_, i) =>
      commented("ada", "10:00", `Comment ${i + 1}`),
    );
  });
  assertHolds(files?.["ticket.md"], "> Comment 1\n", "> Comment 101\n");
});

test("staging leaves no file of an earlier cycle", async (t) => {
  const { files } = await stage(t, undefined, { stageHolds: { "old.patch": "an earlier diff" } });
  assert.deepEqual(
    Object.keys(files ?? {})
      .filter((name) => !name.startsWith("runs/"))
      .toSorted(),
    ["diff.patch", "pr.md", "runs.md", "ticket.md"],
  );
});

test("the ticket the branch names is staged", async (t) => {
  const { staging } = await stage(t, ({ pull, tickets }) => {
    pull.branch = "issue-146-env-boundary-parser";
    tickets.push(newTicket(146, "Env vars are parsed at the boundary"));
  });
  assert.deepEqual(ticketIn(staging), {
    number: 146,
    title: "Env vars are parsed at the boundary",
  });
});

test("the ticket the branch names is staged when the PR closes others too", async (t) => {
  const { staging } = await stage(t, ({ pull }) => {
    pull.labels = [CLOSES_8, CLOSES_7];
  });
  assert.deepEqual(ticketIn(staging), { number: 7, title: "Poll skips closed issues" });
});

test("the only ticket the PR closes is staged when its branch names none", async (t) => {
  const { staging } = await stage(t, ({ pull }) => {
    pull.branch = "throwaway/verify-156";
    pull.labels = [CLOSES_7];
  });
  assert.deepEqual(ticketIn(staging), { number: 7, title: "Poll skips closed issues" });
});

test("a repo asked for by its old name is staged under its own", async (t) => {
  const change = (cycle: Cycle): void => {
    cycle.oldName = "Acme/store";
    cycle.pull.labels = [CLOSES_7];
  };
  const { staging } = await stage(t, change, { repo: "Acme/store" });
  assert.ok(staging.kind === "staged", JSON.stringify(staging));
  assert.equal(staging.cycle.repo, "acme/shop");
});

test("a PR is staged when GitHub fails to run a query once", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.failsNextQuery = true;
  });
  assert.equal(staging.kind, "staged");
});

test("a PR is staged when GitHub times out once", async (t) => {
  const { staging } = await stage(t, undefined, { failures: ["timeout"] });
  assert.equal(staging.kind, "staged");
});

test("an open PR is refused", async (t) => {
  const staged = await stage(t, ({ pull }) => {
    Object.assign(pull, { state: "OPEN", closedAt: null });
  });
  assert.deepEqual(staged, refused("PR #9 is still open"));
});

for (const branch of ["throwaway/verify-156", "reissue-7/issue-7th"]) {
  test(`a PR that closes no ticket is refused when its branch is ${branch}`, async (t) => {
    const staged = await stage(t, ({ pull }) => {
      pull.branch = branch;
    });
    const reason =
      "PR #9 names no ticket: its branch has no issue-<number> and it closes no ticket";
    assert.deepEqual(staged, refused(reason));
  });
}

test("a PR that closes several tickets is refused, naming them, when its branch names none", async (t) => {
  const staged = await stage(t, ({ pull }) => {
    pull.branch = "thin-callers";
    pull.labels = [CLOSES_7, CLOSES_8];
  });
  const reason = "PR #9 closes several tickets and its branch names none: acme/shop#7, acme/shop#8";
  assert.deepEqual(staged, refused(reason));
});

test("a PR that closes only tickets its branch doesn't name is refused, naming them all", async (t) => {
  const staged = await stage(t, ({ pull }) => {
    pull.labels = [CLOSES_8, "part-of-ticket:7"];
  });
  const reason = "PR #9's branch names acme/shop#7, but it closes only acme/shop#8";
  assert.deepEqual(staged, refused(reason));
});

test("a PR that is only part of a ticket names none when its branch names none", async (t) => {
  const staged = await stage(t, ({ pull }) => {
    pull.branch = "thin-callers";
    pull.labels = ["part-of-ticket:7"];
  });
  const reason = "PR #9 names no ticket: its branch has no issue-<number> and it closes no ticket";
  assert.deepEqual(staged, refused(reason));
});

test("a PR that doesn't exist is refused, saying so", async (t) => {
  const staged = await stage(t, undefined, { pr: 404 });
  assert.deepEqual(staged, refused("acme/shop has no PR #404"));
});

test("a PR whose ticket doesn't exist is refused, saying so", async (t) => {
  const staged = await stage(t, ({ pull }) => {
    pull.branch = "issue-404";
  });
  assert.deepEqual(staged, refused("acme/shop has no ticket #404, which PR #9 names"));
});

for (const answer of EVERY_ANSWER) {
  test(`staging stops when GitHub doesn't answer with ${answer}`, async (t) => {
    const change = (cycle: Cycle): void => {
      cycle.broken = { answer, how: "timeout" };
    };
    const staged = await stage(t, change, { willPost: true });
    assert.deepEqual(staged, unreadable(`can't read ${answer}: 504 Gateway Timeout`));
  });

  test(`staging stops when GitHub cuts off ${answer}`, async (t) => {
    const change = (cycle: Cycle): void => {
      cycle.broken = { answer, how: "cut-off" };
    };
    const staged = await stage(t, change, { willPost: true });
    assert.deepEqual(staged, unreadable(`can't read ${answer}: GitHub's answer is unreadable`));
  });
}

test("staging stops when GitHub's answer has an unexpected shape, saying where", async (t) => {
  const staged = await stage(t, (cycle) => {
    cycle.broken = { answer: "the timeline of ticket #7", how: "misshapen" };
  });
  const reason = "can't read the timeline of ticket #7: GitHub's answer is unreadable at 0.event";
  assert.deepEqual(staged, unreadable(reason));
});

test("staging stops when the token can't see the repo, giving GitHub's reason", async (t) => {
  const staged = await stage(t, (cycle) => {
    cycle.isHidden = true;
  });
  const reason = "can't read PR #9: Could not resolve to a Repository with the name 'acme/shop'.";
  assert.deepEqual(staged, unreadable(reason));
});

test("staging fails with the file system's error when the staged files can't be written", async (t) => {
  await assert.rejects(stage(t, undefined, { stagedFolderUnwritable: true }), { code: "ENOTDIR" });
});
