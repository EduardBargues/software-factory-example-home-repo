import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

test("when a report mixes proposals, each is rendered under whether it is worth building", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose(
    s,
    {
      title: "Shorter ticket index",
      layer: "tooling",
      impact: { level: "low", reason: "about a cent per run" },
      effort: { size: "M", reason: "index format and its tests" },
      worth_a_ticket: false,
    },
    { paths: ["pyproject.toml", "src/app.py:10-20"] },
  );
  await when.the_cloud_renders_the_report(s);
  then.it_exited_with(s, 0);
  then.it_printed_only(s, "2\n");
  then.the_body_file_held(
    s,
    `Clean cycle.

## Worth building

### Lint bans bare except
**Impact: medium** — one redone turn · **Effort: S** — one line

- **Layer:** automated-check
- **Repo:** owner/child
- **Problem:** Review fixed a bare except.
- **Evidence:**
  - review run 3: fixed a bare except
- **Change:** Enable ruff rule E722.
- **Paths:** \`pyproject.toml\`, \`src/app.py:10-20\`

## Not worth building

### Shorter ticket index
**Impact: low** — about a cent per run · **Effort: M** — index format and its tests

- **Layer:** tooling
- **Repo:** owner/child
- **Problem:** Review fixed a bare except.
- **Evidence:**
  - review run 3: fixed a bare except
- **Change:** Enable ruff rule E722.
- **Paths:** \`pyproject.toml\`
`,
  );
});

test("when a report has no proposals, it says none is worth building", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  await when.the_cloud_renders_the_report(s);
  then.it_exited_with(s, 0);
  then.the_body_file_held(s, "Clean cycle.\n\n## Worth building\nNone worth building.\n");
});

test("when no proposal is worth building, the report says so above the rest", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose(s, { title: "Skip", worth_a_ticket: false });
  await when.the_developer_runs_retro(s, "9");
  then.it_printed(
    s,
    "\n## Worth building\nNone worth building.\n\n## Not worth building\n\n### Skip\n",
  );
});

test("when proposals differ in worth, impact and effort, they rank by worth, impact over effort, then impact", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  const high = { level: "high", reason: "r" } as const;
  given.the_agent_will_propose(
    s,
    { title: "low-S", impact: { level: "low", reason: "r" } },
    { title: "high-L", impact: high, effort: { size: "L", reason: "r" } },
    { title: "high-S", impact: high },
    { title: "skip-high-S", impact: high, worth_a_ticket: false },
    { title: "medium-M", effort: { size: "M", reason: "r" } },
  );
  await when.the_developer_runs_retro(s, "9");
  then.the_proposals_were_printed_in_order(s, [
    "high-S",
    "high-L",
    "medium-M",
    "low-S",
    "skip-high-S",
  ]);
});

test("when a proposal's cheapest layer is the ticket itself, the report is valid", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose(
    s,
    { title: "Grill the edge cases", layer: "ticket-writing" },
    { title: "Explore rejects vague criteria", layer: "ticket-quality" },
  );
  await when.the_developer_runs_retro(s, "9");
  then.it_exited_with(s, 0);
});

test("when the agent's output is not JSON, the report is invalid and nothing is filed", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_say(s, "## Proposals\nNone.");
  await when.the_developer_runs_retro(s, "9", "--post");
  then.it_exited_with(s, 1);
  then.it_reported(s, "[retro] PR #9: the agent's retro report is INVALID — nothing filed:");
  then.it_reported(s, "  - the agent output is not valid JSON");
  then.it_printed_only(s, "");
  then.nothing_was_filed(s);
});

test("when proposals are malformed, the report is invalid, naming each field", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_send_malformed_proposals(
    s,
    { impact: undefined },
    { effort: undefined },
    { impact: { level: "low" } },
    { effort: { size: "S" } },
    { layer: "vibes" },
    { extra: 1 },
    { evidence: [] },
    { repo: "child" },
    { paths: [] },
    { paths: ["/etc/passwd"] },
  );
  await when.the_developer_runs_retro(s, "9");
  then.it_exited_with(s, 1);
  then.it_rejected_only(s, [
    "proposals[0].impact",
    "proposals[1].effort",
    "proposals[2].impact.reason",
    "proposals[3].effort.reason",
    "proposals[4].layer",
    "proposals[5]",
    "proposals[6].evidence",
    "proposals[7].repo",
    "proposals[8].paths",
    "proposals[9].paths[0]",
  ]);
});

test("when the report names a path on the developer's machine, it is invalid and the run records why", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose(s, {
    problem: "see /Users/dev/notes",
    change: "see /opt/dev/notes",
  });
  await when.the_developer_runs_retro(s, "9", "--post");
  then.it_exited_with(s, 1);
  then.nothing_was_filed(s);
  then.the_run_was_recorded(s, {
    outcome: "failure",
    detail:
      "invalid report: proposals[0].problem: contains a local/absolute path; proposals[0].change: contains a local/absolute path",
    posted: false,
  });
});

test("when the report's summary names a local path, it is invalid", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_sum_up(s, "see /opt/dev/notes");
  await when.the_developer_runs_retro(s, "9");
  then.it_exited_with(s, 1);
  then.it_rejected_only(s, ["summary"]);
});
