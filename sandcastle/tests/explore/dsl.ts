import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExploreReport, Verdict } from "../../explore-report.ts";
import { explore } from "../../interface.ts";
import type {
  ExploreAgentRequest,
  Exploration,
  ExploreDependencies,
  ExploreFailure,
  ExploreRefusal,
  TicketRef,
} from "../../interface.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeGithub } from "../fakes/github.ts";

type World = {
  agent: {
    answer: string;
    error?: string;
    ticket?: string;
    otherTickets?: string;
    request?: ExploreAgentRequest;
  };
  exploration?: Exploration;
};

type Scenario = {
  ticket: TicketRef;
  github: FakeGithub;
  dependencies: ExploreDependencies;
  world: World;
};

const TICKET: TicketRef = { repo: "acme/shop", number: 12 };

const EASY_CALL: ExploreReport = {
  request: "Poll each configured repo once.",
  where: [{ path: "src/app/poll.py:14-21", note: "the poll pass iterates the repo list" }],
  blast_radius: { level: "small", note: "one pure function" },
  door: { type: "two-way", note: "trivially revertible" },
  size: { prs: 1, note: "dedupe the list" },
  readiness: { ready: true, gaps: [] },
  risks: [],
  duplicates: [],
  verdict: { value: "easy-call", reason: "one small PR" },
};

const NOT_READY = { ready: false, gaps: ["no acceptance criteria"] };

const openIssue = (ref: TicketRef, title: string) =>
  newIssue({ ...ref, title, body: `Body of ${title}` });

const reporting = (changes: Partial<ExploreReport>): string =>
  JSON.stringify({ ...EASY_CALL, ...changes });

const exploredTicket = ({ github }: Scenario): FakeGithub["issues"][number] =>
  github.issues[0] ?? assert.fail("GitHub's fake has no ticket");

const allComments = ({ github }: Scenario): string[] => github.issues.flatMap((i) => i.comments);

export const given = {
  an_open_ticket_will_be_explored(t: TestContext): Scenario {
    const checkout = mkdtempSync(join(tmpdir(), "explore-"));
    t.after(() => rmSync(checkout, { recursive: true }));
    const github = fakeGithub(t, [
      "GET issues",
      "GET issue",
      "GET issue/dependencies/blocked_by",
      "POST issue/comments",
      "POST issue/labels",
      "DELETE issue/labels",
    ]);
    github.issues.push({
      ...openIssue(TICKET, "Poll each repo once"),
      labels: ["agent:explore"],
    });
    const world: World = { agent: { answer: reporting({}) } };
    const dependencies: ExploreDependencies = {
      github: github.fetch,
      claude: async (request) => {
        world.agent.request = request;
        if (world.agent.error) throw new Error(world.agent.error);
        world.agent.ticket = readFileSync(join(checkout, ".factory/ticket.md"), "utf8");
        world.agent.otherTickets = readFileSync(join(checkout, ".factory/tickets.md"), "utf8");
        return world.agent.answer;
      },
      checkout,
      supportedRepos: ["acme/shop", "acme/docs"],
      now: () => new Date("2026-12-23T00:00:00Z"),
    };
    return { ticket: TICKET, github, dependencies, world };
  },

  the_ticket_will_be_in_the_repo(scenario: Scenario, repo: string): void {
    scenario.ticket = { ...scenario.ticket, repo };
    exploredTicket(scenario).repo = repo;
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

  the_agent_will_call_it_easy_with_a_one_way_door(scenario: Scenario, note: string): void {
    scenario.world.agent.answer = reporting({ door: { type: "one-way", note } });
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
    scenario.world.exploration = await explore(scenario.ticket, scenario.dependencies);
  },
};

export const outcome = {
  it_was_explored_with_the_whole_report(scenario: Scenario, verdict: Verdict): void {
    const report: ExploreReport = JSON.parse(scenario.world.agent.answer);
    assert.equal(report.verdict.value, verdict);
    assert.deepEqual(scenario.world.exploration, { result: "explored", report });
  },

  it_was_refused(scenario: Scenario, refusal: ExploreRefusal): void {
    assert.deepEqual(scenario.world.exploration, { result: "refused", refusal });
  },

  it_failed(scenario: Scenario, failure: ExploreFailure): void {
    assert.deepEqual(scenario.world.exploration, { result: "failed", failure });
  },

  the_agent_was_given_the_ticket(scenario: Scenario, title: string): void {
    const given = scenario.world.agent.ticket ?? "";
    for (const text of [title, `Body of ${title}`]) assert.ok(given.includes(text), text);
  },

  the_agent_was_given_the_other_tickets(scenario: Scenario, ...headings: string[]): void {
    assert.deepEqual(scenario.world.agent.otherTickets?.match(/(?<=^## ).*/gm), headings);
  },

  the_agent_ran_with(scenario: Scenario, settings: Partial<ExploreAgentRequest>): void {
    assert.partialDeepStrictEqual(scenario.world.agent.request, settings);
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
