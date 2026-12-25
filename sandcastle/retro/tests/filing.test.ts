import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

const ORIGIN =
  'owner/child#7 "Poll skips closed issues", PR owner/child#9 "Poll skips closed issues (#7)"';
const RETRO_TICKET = 'Retro: #7 "Poll skips closed issues"';
const SUB_ISSUE_LABELS = ["retro", "impact:medium", "effort:S"];

test("when a retro is posted, each proposal is filed in its own repo and linked to the retro ticket", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose(
    s,
    {
      title: "Hub skill names the seam",
      repo: "owner/hub",
      impact: { level: "low", reason: "saves a turn" },
    },
    {},
  );
  await when.the_developer_runs_retro(s, "9", "--post");
  then.github_received(s, [
    "repos/owner/child/issues",
    "repos/owner/hub/issues",
    "repos/owner/child/issues",
    "repos/owner/child/issues/102/sub_issues",
    "repos/owner/child/issues/102/sub_issues",
  ]);
  then.the_sub_issues_were_linked(s, [1000, 1010]);
  then.an_issue_was_filed(s, {
    title: "Hub skill names the seam",
    labels: ["retro", "impact:low", "effort:S"],
    body: `**Impact: low** — saves a turn · **Effort: S** — one line

- **Layer:** automated-check
- **Repo:** owner/hub
- **Problem:** Review fixed a bare except.
- **Evidence:**
  - review run 3: fixed a bare except
- **Change:** Enable ruff rule E722.
- **Paths:** \`pyproject.toml\`

From the retro of ${ORIGIN}.`,
  });
});

test("when a retro is posted, its ticket names its origin and lists the proposals in order", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.a_local_run_will_be_kept(s, "run-explore-7-3.json");
  given.a_run_will_have_expired(s);
  given.the_agent_will_propose(
    s,
    { title: "Low", impact: { level: "low", reason: "r" } },
    { title: "Skip", worth_a_ticket: false },
    { title: "High", repo: "owner/hub", impact: { level: "high", reason: "r" } },
  );
  await when.the_developer_runs_retro(s, "9", "--post");
  then.an_issue_was_filed(s, {
    title: RETRO_TICKET,
    labels: ["retro"],
    body: `Retro of ${ORIGIN} (merged).

Clean cycle.

## Proposals by impact over effort

### Worth building

1. owner/hub#100 "High" — impact high · effort S
1. owner/child#101 "Low" — impact low · effort S

### Not worth building

1. owner/child#102 "Skip" — impact medium · effort S

## Origin

- Ticket: owner/child#7 "Poll skips closed issues"
- PR: https://github.com/owner/child/pull/9 (merged)
- Kept runs:
  - [run-explore-7-1-1](https://github.com/owner/child/actions/runs/1) · [artifact](https://github.com/owner/child/actions/runs/1/artifacts/51)
  - [run-review-9-3-1](https://github.com/owner/child/actions/runs/3) · [artifact](https://github.com/owner/child/actions/runs/3/artifacts/53)
- Local runs (not uploaded):
  - \`run-explore-7-3.json\`
- Missing runs:
  - run-implement-7-2-1: the artifact expired`,
  });
});

test("when no posted proposal is worth building, the retro ticket says so above the rest", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose(s, { worth_a_ticket: false });
  await when.the_developer_runs_retro(s, "9", "--post");
  then.an_issue_was_filed(s, {
    title: RETRO_TICKET,
    labels: ["retro"],
    saying: [
      "\n### Worth building\n\nNone worth building.\n\n### Not worth building\n\n1. owner/child#100 ",
    ],
  });
});

test("when a posted retro has no proposals and its PR no ticket, only the retro ticket is filed", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_pr_will_name_no_ticket(s);
  await when.the_developer_runs_retro(s, "9", "--post");
  then.github_received(s, ["repos/owner/child/issues"]);
  then.an_issue_was_filed(s, {
    title: 'Retro: PR #9 "Poll skips closed issues (#7)"',
    labels: ["retro"],
    saying: [
      'Retro of PR owner/child#9 "Poll skips closed issues (#7)" (merged).',
      "\nNo proposals: the cycle shows nothing to improve.\n",
      "- Ticket: none (the PR names no closing issue)",
    ],
  });
});

test("when a proposal touches a protected path, it is filed for a human", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose(s, {
    paths: ["src/app.py", ".github/workflows/ci.yml", ".config/x", "CODING_STANDARDS.md"],
  });
  await when.the_developer_runs_retro(s, "9", "--post");
  then.an_issue_was_filed(s, {
    title: "Lint bans bare except",
    labels: SUB_ISSUE_LABELS,
    saying: [
      "\n**For a human.** It touches a protected path (`.github/workflows/ci.yml`, `.config/x`, `CODING_STANDARDS.md`)",
    ],
  });
  then.an_issue_was_filed(s, {
    title: RETRO_TICKET,
    labels: ["retro"],
    saying: ['"Lint bans bare except" — impact medium · effort S · for a human'],
  });
});

test("when a proposal matches an open retro sub-issue, its evidence is commented there instead", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.github_will_hold(s, {
    repo: "owner/child",
    number: 40,
    title: "lint bans  bare except",
    labels: SUB_ISSUE_LABELS,
  });
  given.the_agent_will_propose(s, {
    evidence: [{ cites: "review run 3", happened: "fixed it again" }],
  });
  await when.the_developer_runs_retro(s, "9", "--post");
  then.github_received(s, ["repos/owner/child/issues", "repos/owner/child/issues/40/comments"]);
  then.a_comment_was_posted(
    s,
    `Seen again in the retro of ${ORIGIN}, listed in https://github.com/owner/child/issues/100.

- **Evidence:**
  - review run 3: fixed it again`,
  );
  then.an_issue_was_filed(s, {
    title: RETRO_TICKET,
    labels: ["retro"],
    saying: ['1. owner/child#40 "lint bans bare except" — impact medium · effort S · seen before'],
  });
});

test("when only a retro ticket, a closed sub-issue or another repo's issue matches, a new one is filed", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  const title = "Lint bans bare except";
  given.github_will_hold(
    s,
    { repo: "owner/child", number: 41, title, labels: ["retro"] },
    { repo: "owner/hub", number: 42, title, labels: SUB_ISSUE_LABELS },
    { repo: "owner/child", number: 43, title, labels: SUB_ISSUE_LABELS, state: "closed" },
  );
  given.the_agent_will_propose_a_change(s);
  await when.the_developer_runs_retro(s, "9", "--post");
  then.github_received(s, [
    "repos/owner/child/issues",
    "repos/owner/child/issues",
    "repos/owner/child/issues/101/sub_issues",
  ]);
});

test("when two proposals share a title, one is filed and the other commented on it", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose(s, {}, { title: "LINT bans bare except" });
  await when.the_developer_runs_retro(s, "9", "--post");
  then.github_received(s, [
    "repos/owner/child/issues",
    "repos/owner/child/issues",
    "repos/owner/child/issues/100/comments",
    "repos/owner/child/issues/101/sub_issues",
  ]);
  then.the_sub_issues_were_linked(s, [1000]);
});

test("when filing fails part-way, retro names what it already posted", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose_a_change(s);
  given.github_will_refuse_to(s, "link a sub-issue", "gh: Validation Failed (HTTP 422)");
  await when.the_developer_runs_retro(s, "9", "--post");
  const failure =
    "Command failed: gh api -X POST repos/owner/child/issues/101/sub_issues -F sub_issue_id=1000; already posted: https://github.com/owner/child/issues/100, https://github.com/owner/child/issues/101";
  then.it_exited_with(s, 1);
  then.it_reported(s, `[retro] PR #9: filing failed — ${failure}\n`);
  then.the_run_was_recorded(s, {
    outcome: "failure",
    detail: `filing failed: ${failure}`,
    posted: false,
  });
});

test("when nothing could be filed, retro says nothing was posted", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.github_will_refuse_to(s, "file an issue", "gh: Forbidden (HTTP 403)");
  await when.the_developer_runs_retro(s, "9", "--post");
  then.it_exited_with(s, 1);
  then.it_reported(s, "gh: Forbidden (HTTP 403)\n");
  then.it_reported(s, "; already posted: nothing\n");
});

test("when GitHub times out while an issue is filed, it is not asked twice", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose_a_change(s);
  given.github_will_refuse_to(s, "file an issue", "gh: Gateway Timeout (HTTP 504)");
  await when.the_developer_runs_retro(s, "9", "--post");
  then.it_exited_with(s, 1);
  then.github_was_asked_only_once_to(s, "file an issue");
});

test("when GitHub times out while a comment is posted, it is not asked twice", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.github_will_hold(s, {
    repo: "owner/child",
    number: 40,
    title: "Lint bans bare except",
    labels: SUB_ISSUE_LABELS,
  });
  given.the_agent_will_propose_a_change(s);
  given.github_will_refuse_to(s, "comment on an issue", "gh: Gateway Timeout (HTTP 504)");
  await when.the_developer_runs_retro(s, "9", "--post");
  then.it_exited_with(s, 1);
  then.github_was_asked_only_once_to(s, "comment on an issue");
});

test("when GitHub times out while a sub-issue is linked, it is not asked twice", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose_a_change(s);
  given.github_will_refuse_to(s, "link a sub-issue", "gh: Gateway Timeout (HTTP 504)");
  await when.the_developer_runs_retro(s, "9", "--post");
  then.it_exited_with(s, 1);
  then.github_was_asked_only_once_to(s, "link a sub-issue");
});
