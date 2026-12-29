import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import type { ExploreAgentRequest, ExploreReport, Verdict } from "../../interface.ts";
import { newIssue } from "../fakes/github.ts";
import type { FakeGithub } from "../fakes/github.ts";
import { EASY_CALL, POST, TICKET, exploreIn, newWorkspace, reporting } from "./run-dsl.ts";
import type { Workspace } from "./run-dsl.ts";

type TicketRef = { repo: string; number: number };

type World = {
  agent: { answer: string; error?: string };
  exploration?: Awaited<ReturnType<typeof exploreIn>>;
};

type Scenario = { t: TestContext; workspace: Workspace; github: FakeGithub; world: World };

const NOT_READY = { ready: false, gaps: ["no acceptance criteria"] };

const openIssue = (ref: TicketRef, title: string) =>
  newIssue({ ...ref, title, body: `Body of ${title}` });

const exploredTicket = ({ workspace }: Scenario): FakeGithub["issues"][number] => workspace.ticket;

const allComments = ({ github }: Scenario): string[] => github.issues.flatMap((i) => i.comments);

export const given = {
  an_open_ticket_will_be_explored(t: TestContext): Scenario {
    const workspace = newWorkspace(t);
    return {
      t,
      workspace,
      github: workspace.github,
      world: { agent: { answer: reporting({}) } },
    };
  },

  the_ticket_will_not_exist(scenario: Scenario): void {
    scenario.github.issues = [];
  },

  the_ticket_will_be_closed(scenario: Scenario): void {
    exploredTicket(scenario).state = "closed";
  },

  the_ticket_will_be_blocked_by(scenario: Scenario, ref: TicketRef): void {
    exploredTicket(scenario).blockers.push(ref);
    scenario.github.issues.push(openIssue(ref, `Blocker ${ref.number}`));
  },

  the_blocker_will_be_closed(scenario: Scenario, ref: TicketRef): void {
    const blocker = scenario.github.issues.find(
      ({ repo, number }) => repo === ref.repo && number === ref.number,
    );
    assert.ok(blocker, "GitHub's fake has no such blocker");
    blocker.state = "closed";
  },

  another_ticket_will_be_open(scenario: Scenario, number: number, title: string): void {
    scenario.github.issues.push(openIssue({ ...TICKET, number }, title));
  },

  a_pull_request_will_be_open(scenario: Scenario, number: number, title: string): void {
    scenario.github.issues.push({
      ...openIssue({ ...TICKET, number }, title),
      isPullRequest: true,
    });
  },

  the_ticket_will_carry(scenario: Scenario, ...labels: string[]): void {
    exploredTicket(scenario).labels.push(...labels);
  },

  the_agent_will_conclude(scenario: Scenario, value: Verdict): void {
    const readiness = value === "easy-call" ? EASY_CALL.readiness : NOT_READY;
    const verdict = { value, reason: "see the readiness" };
    scenario.world.agent.answer = reporting({ readiness, verdict });
  },

  the_agent_will_contradict_itself(scenario: Scenario): void {
    scenario.world.agent.answer = reporting({ readiness: NOT_READY });
  },

  the_agent_will_call_it_easy_with_a_risk(scenario: Scenario, risk: string): void {
    scenario.world.agent.answer = reporting({ risks: [risk] });
  },

  the_agent_will_call_it_easy_touching(scenario: Scenario, ...paths: string[]): void {
    const where = paths.map((path) => ({ path, note: "changes here" }));
    scenario.world.agent.answer = reporting({ where });
  },

  claude_will_fail(scenario: Scenario, error: string): void {
    scenario.world.agent.error = error;
  },

  github_will_refuse_the_label(scenario: Scenario, label: string): void {
    scenario.github.refusedLabel = label;
  },

  github_will_fail(scenario: Scenario, error: string): void {
    const [, status, message] = /^(\d+) (.+)$/.exec(error) ?? [];
    assert.ok(status && message, `not "<status> <message>": ${error}`);
    scenario.github.outage = { status: Number(status), message };
  },
};

export const when = {
  async the_ticket_is_explored(scenario: Scenario): Promise<void> {
    const { t, workspace, world } = scenario;
    world.exploration = await exploreIn(t, workspace, {
      request: POST,
      agentAnswers: ({ sessionFile }) => {
        if (world.agent.error) throw new Error(world.agent.error);
        return { output: world.agent.answer, sessionFile };
      },
    });
  },
};

export const outcome = {
  it_was_explored_with_the_whole_report(scenario: Scenario, verdict: Verdict): void {
    const report: ExploreReport = JSON.parse(scenario.world.agent.answer);
    assert.equal(report.verdict.value, verdict);
    assert.deepEqual(scenario.world.exploration?.run, { result: "explored", verdict });
  },

  it_was_refused(scenario: Scenario, reason: string): void {
    assert.deepEqual(scenario.world.exploration?.run, { result: "refused", reason });
    assert.deepEqual(scenario.world.exploration?.asked, []);
  },

  it_failed(scenario: Scenario, reason: string): void {
    assert.deepEqual(scenario.world.exploration?.run, { result: "failed", reason });
  },

  the_agent_was_given_the_ticket(scenario: Scenario, title: string): void {
    const given = scenario.world.exploration?.staged?.ticket ?? "";
    for (const text of [title, `Body of ${title}`]) assert.ok(given.includes(text), text);
  },

  the_agent_was_given_the_other_tickets(scenario: Scenario, ...headings: string[]): void {
    const listed = scenario.world.exploration?.staged?.others.match(/(?<=^## ).*/gm);
    assert.deepEqual(listed, headings);
  },

  the_agent_ran_with(scenario: Scenario, settings: Partial<ExploreAgentRequest>): void {
    assert.partialDeepStrictEqual(scenario.world.exploration?.asked[0], settings);
  },

  the_ticket_got_one_comment_with(scenario: Scenario, ...texts: string[]): void {
    const { comments } = exploredTicket(scenario);
    assert.equal(comments.length, 1);
    assert.deepEqual(allComments(scenario), comments);
    for (const text of texts) assert.ok(comments[0]?.includes(text), text);
  },

  the_ticket_got_no_comment(scenario: Scenario): void {
    assert.deepEqual(allComments(scenario), []);
  },

  the_ticket_carries_only(scenario: Scenario, ...labels: string[]): void {
    assert.deepEqual(exploredTicket(scenario).labels.toSorted(), labels.toSorted());
  },
};
