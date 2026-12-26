import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ExploreReport, Verdict } from "../explore-report.ts";
import { explore, ticketFrom } from "./interface.ts";
import type { Dependencies, Exploration, Failure, Refusal, TicketRef } from "./interface.ts";

type World = {
  tickets: { ref: TicketRef; state: "open" | "closed"; labels: string[]; blockers: TicketRef[] }[];
  comments: string[];
  githubError?: string;
  agent: { answer: string; error?: string };
  exploration?: Exploration;
  rejection?: string;
};

type Scenario = { ticket: TicketRef; event: unknown; dependencies: Dependencies; world: World };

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

const notImplemented = (): never => assert.fail("not implemented");
const githubServing = (_world: World): typeof fetch => notImplemented;

const reporting = (changes: Partial<ExploreReport>): string =>
  JSON.stringify({ ...EASY_CALL, ...changes });

const exploredTicket = ({ world }: Scenario): World["tickets"][number] =>
  world.tickets[0] ?? assert.fail("the world has no ticket");

export const given = {
  an_open_ticket_will_be_explored(t: TestContext): Scenario {
    const checkout = mkdtempSync(join(tmpdir(), "explore-"));
    t.after(() => rmSync(checkout, { recursive: true }));
    const world: World = {
      tickets: [{ ref: TICKET, state: "open", labels: ["agent:explore"], blockers: [] }],
      comments: [],
      agent: { answer: reporting({}) },
    };
    const dependencies: Dependencies = {
      github: githubServing(world),
      claude: async () => {
        if (world.agent.error) throw new Error(world.agent.error);
        return world.agent.answer;
      },
      checkout,
      supportedRepos: ["acme/shop", "acme/docs"],
      now: () => new Date("2026-12-23T00:00:00Z"),
    };
    return { ticket: TICKET, event: {}, dependencies, world };
  },

  the_ticket_will_be_in_the_repo(scenario: Scenario, repo: string): void {
    scenario.ticket = { ...scenario.ticket, repo };
    exploredTicket(scenario).ref = scenario.ticket;
  },

  the_ticket_will_not_exist(scenario: Scenario): void {
    scenario.world.tickets = [];
  },

  the_ticket_will_be_closed(scenario: Scenario): void {
    exploredTicket(scenario).state = "closed";
  },

  the_ticket_will_be_blocked_by(scenario: Scenario, ref: TicketRef): void {
    exploredTicket(scenario).blockers.push(ref);
    scenario.world.tickets.push({ ref, state: "open", labels: [], blockers: [] });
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

  claude_will_fail(scenario: Scenario, error: string): void {
    scenario.world.agent.error = error;
  },

  github_will_fail(scenario: Scenario, error: string): void {
    scenario.world.githubError = error;
  },

  the_event_will_have_no_ticket(scenario: Scenario): void {
    scenario.event = { action: "labeled", repository: { full_name: "acme/shop" } };
  },
};

export const when = {
  async the_ticket_is_explored(scenario: Scenario): Promise<void> {
    scenario.world.exploration = await explore(scenario.ticket, scenario.dependencies);
  },

  the_ticket_is_read_from_the_event(scenario: Scenario): void {
    try {
      scenario.ticket = ticketFrom(scenario.event);
    } catch (error) {
      if (error instanceof assert.AssertionError) throw error;
      scenario.world.rejection = error instanceof Error ? error.message : String(error);
    }
  },
};

export const outcome = {
  it_was_explored(scenario: Scenario, verdict: Verdict): void {
    assert.deepEqual(scenario.world.exploration, { result: "explored", verdict });
  },

  it_was_refused(scenario: Scenario, refusal: Refusal): void {
    assert.deepEqual(scenario.world.exploration, { result: "refused", refusal });
  },

  it_failed(scenario: Scenario, failure: Failure): void {
    assert.deepEqual(scenario.world.exploration, { result: "failed", failure });
  },

  the_ticket_got_one_comment_with(scenario: Scenario, text: string): void {
    assert.equal(scenario.world.comments.length, 1);
    assert.ok(scenario.world.comments[0]?.includes(text), text);
  },

  the_ticket_got_no_comment(scenario: Scenario): void {
    assert.deepEqual(scenario.world.comments, []);
  },

  the_ticket_carries_only(scenario: Scenario, ...labels: string[]): void {
    assert.deepEqual(exploredTicket(scenario).labels.toSorted(), labels.toSorted());
  },

  the_event_was_rejected(scenario: Scenario, message: string): void {
    assert.equal(scenario.world.rejection, message);
  },
};
