import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeGithub } from "../fakes/github.ts";
import { checkRetroReport, fileRetroReport, retroJsonSchema } from "../../interface.ts";
import type {
  CheckedRetroReport,
  RetroFilingResult,
  RetroProposal,
  RetroRunEnd,
  StagedRetroCycle,
} from "../../interface.ts";

type Fields = Record<string, unknown>;

type Scenario = {
  report: { summary: string; proposals: Fields[] };
  output?: string;
  prRepo: string;
  world: { checked?: CheckedRetroReport; schema?: string };
};

type FilingScenario = Scenario & {
  cycle: StagedRetroCycle;
  github: FakeGithub;
  filing?: RetroFilingResult;
};

type Existing = { repo: string; number: number; title: string };

type Price = {
  impact: RetroProposal["impact"]["level"];
  effort: RetroProposal["effort"]["size"];
  worth: boolean;
};

const PR_REPO = "acme/shop";
const RETRO_TICKET = 100;
const SUB_ISSUE_LABELS = ["retro", "impact:medium", "effort:S"];
const CHECKOUT = "/srv/work/shop";
const HOME = "/srv/dev";

const CYCLE: StagedRetroCycle = {
  repo: PR_REPO,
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
      artifactName: "run-review-9-1-2",
      workflowRunUrl: "https://github.com/acme/shop/actions/runs/1",
      artifactUrl: "https://github.com/acme/shop/actions/runs/1/artifacts/5",
    },
  ],
  localRunSummaryFiles: ["run-explore-7-3.json"],
  missingRuns: [{ task: "implement", reason: "none-kept" }],
};

const proposal = (over: Fields): Fields => ({
  title: "Lint bans bare except",
  layer: "automated-check",
  repo: PR_REPO,
  problem: "Review fixed a bare except the implementer wrote.",
  evidence: [{ cites: "review run 123", happened: "fixed src/app/poll.py:14, a bare except" }],
  change: "Enable ruff rule E722 in pyproject.toml.",
  paths: ["pyproject.toml"],
  impact: { level: "medium", reason: "one redone review turn per occurrence" },
  effort: { size: "S", reason: "one line of lint config" },
  aspects: ["quality"],
  worth_a_ticket: true,
  ...over,
});

const filedIn = (repo: string, number: number): object => ({
  repo,
  number,
  url: `https://github.com/${repo}/issues/${number}`,
});

const withoutRunEnd = ({ filing }: FilingScenario): object => {
  const { runEnd: _, ...result } = filing ?? {};
  return result;
};

const retroTicketIn = ({ github }: FilingScenario) =>
  github.issues.find(({ number }) => number === RETRO_TICKET);

const errorsOf = ({ world }: Scenario): string[] => {
  assert.equal(world.checked?.kind, "invalid");
  return world.checked.errors;
};

export const given = {
  a_report(summary: string): Scenario {
    return { report: { summary, proposals: [] }, prRepo: PR_REPO, world: {} };
  },

  a_report_to_file(t: TestContext, summary: string): FilingScenario {
    return {
      ...given.a_report(summary),
      cycle: { ...CYCLE },
      github: fakeGithub(t, [
        "GET issues",
        "POST issues",
        "PATCH issue",
        "POST issue/comments",
        "POST issue/sub_issues",
      ]),
    };
  },

  a_report_without_proposals(t: TestContext, summary: string): FilingScenario {
    return given.a_report_to_file(t, summary);
  },

  the_diff_was_too_large({ cycle }: FilingScenario): void {
    assert.equal(cycle.origin.kind, "pr");
    if (cycle.origin.kind === "pr") cycle.origin = { ...cycle.origin, prDiff: "too-large" };
  },

  the_ticket_is_titled({ cycle }: FilingScenario, title: string): void {
    cycle.ticket = { ...cycle.ticket, title };
  },

  github_is_unreachable({ github }: FilingScenario, { sends }: { sends: number }): void {
    github.failures = Array.from({ length: sends }, () => "unreachable");
  },

  connecting_to_github_times_out({ github }: FilingScenario): void {
    github.failures = ["connect-timeout"];
  },

  connecting_to_github_times_out_in_fetch({ github }: FilingScenario): void {
    github.failures = ["connect-timeout-fired"];
  },

  one_github_address_refuses_and_the_other_resets({ github }: FilingScenario): void {
    github.failures = ["one-address-resets"];
  },

  github_fails_on_its_side({ github }: FilingScenario): void {
    github.failures = ["server-error"];
  },

  github_refuses_every_connection({ github }: FilingScenario): void {
    github.failures = Array.from({ length: 4 }, () => "connection-refused");
  },

  the_network_is_lost_after_the_create_leaves({ github }: FilingScenario): void {
    github.failures = ["route-lost"];
  },

  githubs_answer_is_cut_off({ github }: FilingScenario): void {
    github.failures = ["answer-cut-off"];
  },

  github_times_out({ github }: FilingScenario): void {
    github.failures = ["timeout"];
  },

  the_connection_drops({ github }: FilingScenario): void {
    github.failures = ["dropped"];
  },

  github_refuses({ github }: FilingScenario): void {
    github.failures = ["refused"];
  },

  github_refuses_request({ github }: FilingScenario, { after }: { after: number }): void {
    github.failures = [...Array.from({ length: after }, () => null), "refused"];
  },

  github_times_out_with_a_page({ github }: FilingScenario, { after }: { after: number }): void {
    github.failures = [...Array.from({ length: after }, () => null), "timeout-page"];
  },

  github_times_out_on_request({ github }: FilingScenario, { after }: { after: number }): void {
    github.failures = [...Array.from({ length: after }, () => null), "timeout"];
  },

  github_times_out_on_the_list({ github }: FilingScenario): void {
    github.failures = ["timeout"];
  },

  githubs_second_answer_is_cut_off({ github }: FilingScenario): void {
    github.failures = [null, "answer-cut-off"];
  },

  githubs_every_answer_is_cut_off({ github }: FilingScenario): void {
    github.failures = Array.from({ length: 4 }, () => "answer-cut-off");
  },

  github_is_unreachable_for_the_comment({ github }: FilingScenario): void {
    github.failures = [null, null, "unreachable"];
  },

  github_refuses_to_list_the_second_repo({ github }: FilingScenario): void {
    github.failures = [null, "refused"];
  },

  an_open_sub_issue({ github }: FilingScenario, issue: Existing): void {
    github.issues.push(newIssue({ labels: SUB_ISSUE_LABELS, ...issue }));
  },

  open_sub_issues(scenario: FilingScenario, { count }: { count: number }): void {
    for (let number = 1; number <= count; number++) {
      given.an_open_sub_issue(scenario, { repo: PR_REPO, number, title: `Catch ${number}` });
    }
  },

  an_open_pull_request({ github }: FilingScenario, pr: Existing): void {
    github.issues.push(newIssue({ labels: SUB_ISSUE_LABELS, isPullRequest: true, ...pr }));
  },

  a_closed_sub_issue(scenario: FilingScenario, issue: Existing): void {
    scenario.github.issues.push(newIssue({ labels: SUB_ISSUE_LABELS, state: "closed", ...issue }));
  },

  an_open_retro_ticket(scenario: FilingScenario, issue: Existing): void {
    given.an_open_sub_issue(scenario, issue);
  },

  an_open_issue_retro_did_not_file({ github }: FilingScenario, issue: Existing): void {
    github.issues.push(newIssue({ labels: ["impact:medium"], ...issue }));
  },

  the_token_is_replaced({ github }: FilingScenario): void {
    github.replaceToken();
  },

  the_token_is_replaced_before_the_next_send({ github }: FilingScenario): void {
    github.failures = ["unreachable"];
    github.replacesTokenOnFailure = true;
  },

  only_gh_holds_the_token({ github }: FilingScenario): void {
    github.keepTokenInGh();
  },

  no_token_is_held({ github }: FilingScenario): void {
    github.keepTokenInGh(false);
  },

  the_pr_is_in(scenario: Scenario, repo: string): void {
    scenario.prRepo = repo;
  },

  a_proposal(scenario: Scenario, over: Fields = {}): void {
    scenario.report.proposals.push(proposal(over));
  },

  a_priced_proposal(scenario: Scenario, title: string, { impact, effort, worth }: Price): void {
    const reason = "about one turn";
    given.a_proposal(scenario, {
      title,
      impact: { level: impact, reason },
      effort: { size: effort, reason },
      worth_a_ticket: worth,
    });
  },

  a_proposal_without(scenario: Scenario, field: string): void {
    const { [field]: _, ...rest } = proposal({ title: `No ${field}` });
    scenario.report.proposals.push(rest);
  },

  an_unknown_report_field(scenario: Scenario): void {
    Object.assign(scenario.report, { extra: 1 });
  },

  the_agent_answers(scenario: Scenario, output: string): void {
    scenario.output = output;
  },
};

export const when = {
  the_report_is_checked(scenario: Scenario): void {
    const output = scenario.output ?? JSON.stringify(scenario.report);
    scenario.world.checked = checkRetroReport(
      { output, repo: scenario.prRepo },
      { checkout: CHECKOUT, home: HOME },
    );
  },

  async the_report_is_filed(scenario: FilingScenario): Promise<void> {
    when.the_report_is_checked(scenario);
    const { cycle, github, world } = scenario;
    assert.equal(world.checked?.kind, "valid", JSON.stringify(world.checked));
    const { summary, proposals } = world.checked;
    scenario.filing = await fileRetroReport(
      { cycle, summary, ranked: proposals },
      { github: github.fetch },
    );
  },

  the_schema_is_requested(scenario: Scenario): void {
    scenario.world.schema = retroJsonSchema;
  },
};

export const outcome = {
  the_retro_ticket_was_filed(scenario: FilingScenario, number: number): void {
    assert.deepEqual(withoutRunEnd(scenario), {
      kind: "filed",
      ticket: filedIn(PR_REPO, number),
      subIssues: [],
      recurred: [],
    });
  },

  the_sub_issues_were_filed(
    scenario: FilingScenario,
    subIssues: { repo: string; number: number }[],
    { recurred = [] }: { recurred?: { repo: string; number: number }[] } = {},
  ): void {
    assert.deepEqual(withoutRunEnd(scenario), {
      kind: "filed",
      ticket: filedIn(PR_REPO, RETRO_TICKET),
      subIssues: subIssues.map(({ repo, number }) => filedIn(repo, number)),
      recurred: recurred.map(({ repo, number }) => filedIn(repo, number)),
    });
  },

  the_retro_ticket_held(
    { github }: FilingScenario,
    subIssues: { repo: string; title: string; labels: string[] }[],
  ): void {
    assert.deepEqual(
      github.issues
        .filter(({ number }) => number > RETRO_TICKET)
        .map(({ repo, title, labels, parent }) => ({ repo, title, labels, parent })),
      subIssues.map((expected) => ({ ...expected, parent: `${PR_REPO}#${RETRO_TICKET}` })),
    );
  },

  only_these_recurred(
    { filing }: FilingScenario,
    recurred: { repo: string; number: number }[],
  ): void {
    assert.equal(filing?.kind, "filed");
    assert.deepEqual(filing.subIssues, []);
    assert.deepEqual(
      filing.recurred,
      recurred.map(({ repo, number }) => filedIn(repo, number)),
    );
  },

  the_sub_issue_was_commented({ github }: FilingScenario, number: number, comment: string): void {
    assert.deepEqual(github.issues.find((issue) => issue.number === number)?.comments, [comment]);
  },

  nothing_was_commented({ github }: FilingScenario): void {
    assert.deepEqual(
      github.issues.flatMap(({ comments }) => comments),
      [],
    );
  },

  the_retro_ticket_listed(scenario: FilingScenario, lines: string[]): void {
    const [, list = ""] = (retroTicketIn(scenario)?.body ?? "").split(
      /^## Proposals by impact over effort$|^## Origin$/m,
    );
    assert.deepEqual(
      list.split("\n").filter((line) => /^(### |1\. |None |<details>)/.test(line)),
      lines,
    );
  },

  filing_stopped(
    scenario: FilingScenario,
    expected: { posted: string[]; maybePosted: string | null; reason: string },
  ): void {
    assert.deepEqual(withoutRunEnd(scenario), {
      kind: "partly-filed",
      ticket: filedIn(PR_REPO, RETRO_TICKET),
      ...expected,
    });
  },

  the_run_ended_with({ filing }: FilingScenario, runEnd: RetroRunEnd): void {
    assert.deepEqual(filing?.runEnd, runEnd);
  },

  github_was_written_in_order({ github }: FilingScenario, expected: string[]): void {
    assert.deepEqual(
      github.writes.map(({ did }) => did),
      expected,
    );
  },

  the_retro_ticket_began_without_a_list({ github }: FilingScenario, ...texts: string[]): void {
    const body = github.writes[0]?.body ?? "";
    for (const text of texts) assert.ok(body.includes(text), text);
    assert.ok(!body.includes("## Proposals"), body);
  },

  the_retro_ticket_was_labelled(scenario: FilingScenario, labels: string[]): void {
    assert.deepEqual(retroTicketIn(scenario)?.labels, labels);
  },

  the_sub_issue_said({ github }: FilingScenario, title: string, ...texts: string[]): void {
    const { body } = github.issues.find((issue) => issue.title === title) ?? {};
    for (const text of texts) assert.ok(body?.includes(text), text);
  },

  nothing_was_filed(scenario: FilingScenario, reason: string): void {
    assert.deepEqual(withoutRunEnd(scenario), { kind: "not-filed", maybePosted: null, reason });
    assert.deepEqual(scenario.github.issues, []);
  },

  it_may_have_been_filed(scenario: FilingScenario, title: string, reason: string): void {
    assert.deepEqual(withoutRunEnd(scenario), { kind: "not-filed", maybePosted: title, reason });
  },

  github_was_sent_the_create({ github }: FilingScenario, { times }: { times: number }): void {
    assert.equal(github.sends, times);
  },

  github_holds_only({ github }: FilingScenario, ...titles: string[]): void {
    assert.deepEqual(
      github.issues.map(({ repo, title, labels }) => ({ repo, title, labels })),
      titles.map((title) => ({ repo: PR_REPO, title, labels: ["retro"] })),
    );
  },

  the_retro_ticket_ended(scenario: FilingScenario, lines: string[]): void {
    const body = retroTicketIn(scenario)?.body ?? "";
    assert.equal(body.split("\n").slice(-lines.length).join("\n"), lines.join("\n"));
  },

  the_retro_ticket_said(scenario: FilingScenario, ...texts: string[]): void {
    for (const text of texts) assert.ok(retroTicketIn(scenario)?.body.includes(text), text);
  },

  it_was_valid(scenario: Scenario, summary: string, titles: string[]): void {
    const { checked } = scenario.world;
    assert.equal(checked?.kind, "valid", JSON.stringify(checked));
    assert.equal(checked.summary, summary);
    assert.deepEqual(
      checked.proposals.map((p) => p.title),
      titles,
    );
  },

  its_proposals_landed_in({ world: { checked } }: Scenario, repos: string[]): void {
    assert.equal(checked?.kind, "valid", JSON.stringify(checked));
    assert.deepEqual(
      checked.proposals.map((p) => p.repo),
      repos,
    );
  },

  it_was_invalid(scenario: Scenario, errors: string[]): void {
    assert.deepEqual(errorsOf(scenario), errors);
  },

  it_was_invalid_at(scenario: Scenario, places: string[]): void {
    assert.deepEqual(
      errorsOf(scenario).map((error) => error.slice(0, error.indexOf(": "))),
      places,
    );
  },

  it_was_not_json(scenario: Scenario): void {
    const errors = errorsOf(scenario);
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? "", /^the agent output is not valid JSON \(/);
  },

  the_schema_required(scenario: Scenario, fields: string[]): void {
    const schema = JSON.parse(scenario.world.schema ?? "");
    assert.deepEqual(schema.required, ["summary", "proposals"]);
    assert.deepEqual(schema.properties.proposals.items.required, fields);
  },

  the_schema_told_the_agent(scenario: Scenario, ...texts: string[]): void {
    for (const text of texts) assert.ok(scenario.world.schema?.includes(text), text);
  },
};
