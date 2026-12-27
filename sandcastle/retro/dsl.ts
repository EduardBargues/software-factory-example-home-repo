import assert from "node:assert/strict";
import { checkReport, retroJsonSchema } from "./interface.ts";
import type { CheckedReport, RetroProposal } from "./interface.ts";

type Fields = Record<string, unknown>;

type Scenario = {
  report: { summary: string; proposals: Fields[] };
  output?: string;
  prRepo: string;
  world: { checked?: CheckedReport; schema?: string };
};

type Price = {
  impact: RetroProposal["impact"]["level"];
  effort: RetroProposal["effort"]["size"];
  worth: boolean;
};

const PR_REPO = "acme/shop";
const CHECKOUT = "/srv/work/shop";
const HOME = "/srv/dev";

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

const errorsOf = ({ world }: Scenario): string[] => {
  assert.equal(world.checked?.kind, "invalid");
  return world.checked.errors;
};

export const given = {
  a_report(summary: string): Scenario {
    return { report: { summary, proposals: [] }, prRepo: PR_REPO, world: {} };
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
    scenario.world.checked = checkReport(
      { output, repo: scenario.prRepo },
      { checkout: CHECKOUT, home: HOME },
    );
  },

  the_schema_is_requested(scenario: Scenario): void {
    scenario.world.schema = retroJsonSchema;
  },
};

export const outcome = {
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
