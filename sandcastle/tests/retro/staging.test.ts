import { test } from "node:test";
import assert from "node:assert/strict";
import type { RetroStaging } from "../../interface.ts";
import { at, commented, committed, newTicket, reviewComment, stage } from "./staging-dsl.ts";
import type { Cycle } from "./staging-dsl.ts";

const SHOP_7 = { repo: "acme/shop", number: 7 };
const SHOP_8 = { repo: "acme/shop", number: 8 };
const HOME_7 = { repo: "acme/home", number: 7 };

const EVERY_ANSWER = [
  "PR #9",
  "the timeline of PR #9",
  "the review comments of PR #9",
  "ticket #7",
  "the timeline of ticket #7",
];

const refused = (reason: string): object => ({
  staging: { kind: "refused", reason },
  files: undefined,
});

const unreadable = (reason: string): object => ({
  staging: { kind: "unreadable", reason },
  files: undefined,
});

const ticketIn = (staging: RetroStaging): object => {
  assert.ok(staging.kind === "staged", JSON.stringify(staging));
  return staging.origin.ticket;
};

const assertHolds = (text: string | undefined, ...expected: string[]): void => {
  for (const each of expected) assert.ok(text?.includes(each), `${each}\n\nis not in\n\n${text}`);
};

test("a merged PR's files hold the PR, its ticket and what the human did after review", {
  expectFailure: /not implemented/,
}, async (t) => {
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
    origin: {
      repo: "acme/shop",
      ticket: { number: 7, title: "Poll skips closed issues" },
      pr: {
        number: 9,
        title: "Skip closed issues",
        url: "https://github.com/acme/shop/pull/9",
        outcome: "merged",
      },
    },
  });
  assert.deepEqual(Object.keys(files ?? {}).toSorted(), ["pr.md", "ticket.md"]);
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

test("a closed PR's file says it was not merged", {
  expectFailure: /not implemented/,
}, async (t) => {
  const { staging, files } = await stage(t, ({ pull }) => {
    pull.state = "CLOSED";
  });
  assert.ok(staging.kind === "staged", JSON.stringify(staging));
  assert.equal(staging.origin.pr.outcome, "closed");
  assertHolds(files?.["pr.md"], "**Outcome:** closed without merging at 2026-12-23T15:00:00Z");
});

test("a ticket's file holds its edits, labels, comments, links and parent", {
  expectFailure: /not implemented/,
}, async (t) => {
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
    "- Parent: #5 Spec: polling",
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

test("a PR that was never reviewed shows nothing as done after review", {
  expectFailure: /not implemented/,
}, async (t) => {
  const { files } = await stage(t, ({ pull }) => {
    pull.timeline = [commented("ada", "14:40", "Merging")];
  });
  assertHolds(
    files?.["pr.md"],
    "## Review report\n\nNo review report found on this PR.",
    "### Commits\nNone.\n\n### Comments\nNone.\n",
  );
});

test("what a deleted account wrote is still staged", {
  expectFailure: /not implemented/,
}, async (t) => {
  const { files } = await stage(t, ({ pull, ticket }) => {
    ticket.edits = [{ by: null, at: at("09:00"), body: "Skip some." }];
    pull.reviewComments = [reviewComment(null, "14:20", { path: "poll.py", body: "Rename it" })];
  });
  assertHolds(files?.["ticket.md"], "### 2026-12-23T09:00:00Z by ? (body as of this edit)");
  assertHolds(files?.["pr.md"], "- 2026-12-23T14:20:00Z ?: On poll.py: Rename it");
});

test("a timeline longer than one page is staged whole", {
  expectFailure: /not implemented/,
}, async (t) => {
  const { files } = await stage(t, ({ ticket }) => {
    ticket.timeline = Array.from({ length: 101 }, (_, i) =>
      commented("ada", "10:00", `Comment ${i + 1}`),
    );
  });
  assertHolds(files?.["ticket.md"], "> Comment 1\n", "> Comment 101\n");
});

test("staging leaves no file of an earlier cycle", {
  expectFailure: /not implemented/,
}, async (t) => {
  const { files } = await stage(t, undefined, { stageHolds: { "diff.patch": "an earlier diff" } });
  assert.deepEqual(Object.keys(files ?? {}).toSorted(), ["pr.md", "ticket.md"]);
});

test("the ticket the branch names is staged", { expectFailure: /not implemented/ }, async (t) => {
  const { staging } = await stage(t, ({ pull, tickets }) => {
    pull.branch = "issue-146-env-boundary-parser";
    tickets.push(newTicket(146, "Env vars are parsed at the boundary"));
  });
  assert.deepEqual(ticketIn(staging), {
    number: 146,
    title: "Env vars are parsed at the boundary",
  });
});

test("the ticket the branch names is staged when the PR closes others too", {
  expectFailure: /not implemented/,
}, async (t) => {
  const { staging } = await stage(t, ({ pull }) => {
    pull.closes = [SHOP_8, SHOP_7];
  });
  assert.deepEqual(ticketIn(staging), { number: 7, title: "Poll skips closed issues" });
});

test("the only ticket the PR closes is staged when its branch names none", {
  expectFailure: /not implemented/,
}, async (t) => {
  const { staging } = await stage(t, ({ pull }) => {
    pull.branch = "throwaway/verify-156";
    pull.closes = [SHOP_7];
  });
  assert.deepEqual(ticketIn(staging), { number: 7, title: "Poll skips closed issues" });
});

test("a repo asked for by its old name is staged under its own", {
  expectFailure: /not implemented/,
}, async (t) => {
  const change = (cycle: Cycle): void => {
    cycle.oldName = "Acme/store";
    cycle.pull.closes = [SHOP_7];
  };
  const { staging } = await stage(t, change, { repo: "Acme/store" });
  assert.ok(staging.kind === "staged", JSON.stringify(staging));
  assert.equal(staging.origin.repo, "acme/shop");
});

test("a PR is staged when GitHub fails to run a query once", {
  expectFailure: /not implemented/,
}, async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.failsNextQuery = true;
  });
  assert.equal(staging.kind, "staged");
});

test("a PR is staged when GitHub times out once", {
  expectFailure: /not implemented/,
}, async (t) => {
  const { staging } = await stage(t, undefined, { failures: ["timeout"] });
  assert.equal(staging.kind, "staged");
});

test("an open PR is refused", { expectFailure: /not implemented/ }, async (t) => {
  const staged = await stage(t, ({ pull }) => {
    Object.assign(pull, { state: "OPEN", closedAt: null });
  });
  assert.deepEqual(staged, refused("PR #9 is still open"));
});

for (const branch of ["throwaway/verify-156", "reissue-7/issue-7th"]) {
  test(`a PR that closes no ticket is refused when its branch is ${branch}`, {
    expectFailure: /not implemented/,
  }, async (t) => {
    const staged = await stage(t, ({ pull }) => {
      pull.branch = branch;
    });
    const reason =
      "PR #9 names no ticket: its branch has no issue-<number> and it closes no ticket";
    assert.deepEqual(staged, refused(reason));
  });
}

test("a PR that closes several tickets is refused, naming them, when its branch names none", {
  expectFailure: /not implemented/,
}, async (t) => {
  const staged = await stage(t, ({ pull }) => {
    pull.branch = "thin-callers";
    pull.closes = [SHOP_7, SHOP_8];
  });
  const reason = "PR #9 closes several tickets and its branch names none: acme/shop#7, acme/shop#8";
  assert.deepEqual(staged, refused(reason));
});

test("a PR that closes only tickets its branch doesn't name is refused, naming them all", {
  expectFailure: /not implemented/,
}, async (t) => {
  const staged = await stage(t, ({ pull }) => {
    pull.closes = [SHOP_8, HOME_7];
  });
  const reason = "PR #9's branch names acme/shop#7, but it closes only acme/shop#8, acme/home#7";
  assert.deepEqual(staged, refused(reason));
});

test("a PR that closes only a ticket in another repo is refused", {
  expectFailure: /not implemented/,
}, async (t) => {
  const staged = await stage(t, ({ pull }) => {
    pull.branch = "thin-callers";
    pull.closes = [HOME_7];
  });
  assert.deepEqual(staged, refused("PR #9 closes only a ticket in another repo: acme/home#7"));
});

test("a PR that doesn't exist is refused, saying so", {
  expectFailure: /not implemented/,
}, async (t) => {
  const staged = await stage(t, undefined, { pr: 404 });
  assert.deepEqual(staged, refused("acme/shop has no PR #404"));
});

test("a PR whose ticket doesn't exist is refused, saying so", {
  expectFailure: /not implemented/,
}, async (t) => {
  const staged = await stage(t, ({ pull }) => {
    pull.branch = "issue-404";
  });
  assert.deepEqual(staged, refused("acme/shop has no ticket #404, which PR #9 names"));
});

for (const answer of EVERY_ANSWER) {
  test(`staging stops when GitHub doesn't answer with ${answer}`, {
    expectFailure: /not implemented/,
  }, async (t) => {
    const staged = await stage(t, (cycle) => {
      cycle.broken = { answer, how: "timeout" };
    });
    assert.deepEqual(staged, unreadable(`can't read ${answer}: 504 Gateway Timeout`));
  });

  test(`staging stops when GitHub cuts off ${answer}`, {
    expectFailure: /not implemented/,
  }, async (t) => {
    const staged = await stage(t, (cycle) => {
      cycle.broken = { answer, how: "cut-off" };
    });
    assert.deepEqual(staged, unreadable(`can't read ${answer}: GitHub's answer is unreadable`));
  });
}

test("staging stops when GitHub's answer has an unexpected shape, saying where", {
  expectFailure: /not implemented/,
}, async (t) => {
  const staged = await stage(t, (cycle) => {
    cycle.broken = { answer: "the timeline of ticket #7", how: "misshapen" };
  });
  const reason = "can't read the timeline of ticket #7: GitHub's answer is unreadable at 0.event";
  assert.deepEqual(staged, unreadable(reason));
});

test("staging stops when the token can't see the repo, giving GitHub's reason", {
  expectFailure: /not implemented/,
}, async (t) => {
  const staged = await stage(t, (cycle) => {
    cycle.isHidden = true;
  });
  const reason = "can't read PR #9: Could not resolve to a Repository with the name 'acme/shop'.";
  assert.deepEqual(staged, unreadable(reason));
});
