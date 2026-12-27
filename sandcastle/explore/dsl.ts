import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ExploreReport, Verdict } from "../explore-report.ts";
import { explore } from "./interface.ts";
import type {
  AgentRequest,
  Dependencies,
  Exploration,
  Failure,
  Refusal,
  TicketRef,
} from "./interface.ts";

type Ticket = {
  ref: TicketRef;
  title: string;
  state: "open" | "closed";
  labels: string[];
  blockers: TicketRef[];
};

type World = {
  tickets: Ticket[];
  pullRequests: { ref: TicketRef; title: string }[];
  comments: string[];
  githubError?: string;
  refusedLabel?: string;
  agent: {
    answer: string;
    error?: string;
    ticket?: string;
    otherTickets?: string;
    request?: AgentRequest;
  };
  exploration?: Exploration;
};

type Scenario = { ticket: TicketRef; dependencies: Dependencies; world: World };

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

const issue = ({ ref, title, state, labels }: Ticket) => ({
  number: ref.number,
  title,
  body: `Body of ${title}`,
  state,
  labels: labels.map((name) => ({ name })),
  closed_at: state === "closed" ? "2026-12-01T00:00:00Z" : null,
  repository_url: `https://api.github.com/repos/${ref.repo}`,
});

const ISSUE_URL = /^\/repos\/([^/]+\/[^/]+)\/issues(?:\/(\d+)(\/.+)?)?$/;

const githubServing =
  (world: World): typeof fetch =>
  async (input, init) => {
    if (world.githubError) {
      const [, status, message] = /^(\d+) (.+)$/.exec(world.githubError) ?? [];
      return Response.json({ message }, { status: Number(status) });
    }
    const url = new URL(String(input));
    const method = init?.method ?? "GET";
    const [, repo, number, rest = ""] = ISSUE_URL.exec(url.pathname) ?? [];
    const sent = init?.body ? JSON.parse(String(init.body)) : {};
    const inRepo = ({ ref }: { ref: TicketRef }) => ref.repo === repo;

    if (repo && !number) {
      const state = url.searchParams.get("state");
      return Response.json([
        ...world.tickets.filter((t) => inRepo(t) && t.state === state).map(issue),
        ...(state === "open" ? world.pullRequests.filter(inRepo) : []).map((pr) => ({
          ...issue({ ...pr, state: "open", labels: [], blockers: [] }),
          pull_request: {},
        })),
      ]);
    }
    const ticket = world.tickets.find((t) => inRepo(t) && t.ref.number === Number(number));
    if (!ticket) return Response.json({ message: "Not Found" }, { status: 404 });
    if (method === "DELETE" && rest.startsWith("/labels/")) {
      const removed = decodeURIComponent(rest.slice("/labels/".length));
      ticket.labels = ticket.labels.filter((name) => name !== removed);
      return Response.json(issue(ticket).labels);
    }
    switch (`${method} ${rest}`) {
      case "GET ":
        return Response.json(issue(ticket));
      case "GET /dependencies/blocked_by":
        return Response.json(
          world.tickets
            .filter(({ ref }) => ticket.blockers.some((blocker) => isDeepStrictEqual(blocker, ref)))
            .map(issue),
        );
      case "POST /comments":
        world.comments.push(sent.body);
        return Response.json({ id: world.comments.length }, { status: 201 });
      case "POST /labels":
        if (sent.labels.includes(world.refusedLabel)) {
          return Response.json({ message: "Resource not accessible" }, { status: 403 });
        }
        ticket.labels = [...new Set([...ticket.labels, ...sent.labels])];
        return Response.json(issue(ticket).labels);
      default:
        return assert.fail(`GitHub's fake has no answer for ${method} ${url.pathname}`);
    }
  };

const reporting = (changes: Partial<ExploreReport>): string =>
  JSON.stringify({ ...EASY_CALL, ...changes });

const exploredTicket = ({ world }: Scenario): World["tickets"][number] =>
  world.tickets[0] ?? assert.fail("the world has no ticket");

export const given = {
  an_open_ticket_will_be_explored(t: TestContext): Scenario {
    const checkout = mkdtempSync(join(tmpdir(), "explore-"));
    t.after(() => rmSync(checkout, { recursive: true }));
    const world: World = {
      tickets: [
        {
          ref: TICKET,
          title: "Poll each repo once",
          state: "open",
          labels: ["agent:explore"],
          blockers: [],
        },
      ],
      pullRequests: [],
      comments: [],
      agent: { answer: reporting({}) },
    };
    const dependencies: Dependencies = {
      github: githubServing(world),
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
    return { ticket: TICKET, dependencies, world };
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
    const title = `Blocker ${ref.number}`;
    scenario.world.tickets.push({ ref, title, state: "open", labels: [], blockers: [] });
  },

  the_blocker_will_be_closed(scenario: Scenario, ref: TicketRef): void {
    const blocker = scenario.world.tickets.find((t) => isDeepStrictEqual(t.ref, ref));
    assert.ok(blocker, "the world has no such blocker");
    blocker.state = "closed";
  },

  another_ticket_will_be_open(scenario: Scenario, number: number, title: string): void {
    const ref = { ...TICKET, number };
    scenario.world.tickets.push({ ref, title, state: "open", labels: [], blockers: [] });
  },

  a_pull_request_will_be_open(scenario: Scenario, number: number, title: string): void {
    scenario.world.pullRequests.push({ ref: { ...TICKET, number }, title });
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
    scenario.world.refusedLabel = label;
  },

  github_will_fail(scenario: Scenario, error: string): void {
    scenario.world.githubError = error;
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

  it_was_refused(scenario: Scenario, refusal: Refusal): void {
    assert.deepEqual(scenario.world.exploration, { result: "refused", refusal });
  },

  it_failed(scenario: Scenario, failure: Failure): void {
    assert.deepEqual(scenario.world.exploration, { result: "failed", failure });
  },

  the_agent_was_given_the_ticket(scenario: Scenario, title: string): void {
    const given = scenario.world.agent.ticket ?? "";
    for (const text of [title, `Body of ${title}`]) assert.ok(given.includes(text), text);
  },

  the_agent_was_given_the_other_tickets(scenario: Scenario, ...headings: string[]): void {
    assert.deepEqual(scenario.world.agent.otherTickets?.match(/(?<=^## ).*/gm), headings);
  },

  the_agent_ran_with(scenario: Scenario, settings: Partial<AgentRequest>): void {
    assert.partialDeepStrictEqual(scenario.world.agent.request, settings);
  },

  the_ticket_got_one_comment_with(scenario: Scenario, ...texts: string[]): void {
    assert.equal(scenario.world.comments.length, 1);
    for (const text of texts) assert.ok(scenario.world.comments[0]?.includes(text), text);
  },

  the_ticket_got_no_comment(scenario: Scenario): void {
    assert.deepEqual(scenario.world.comments, []);
  },

  the_ticket_carries_only(scenario: Scenario, ...labels: string[]): void {
    assert.deepEqual(exploredTicket(scenario).labels.toSorted(), labels.toSorted());
  },
};
