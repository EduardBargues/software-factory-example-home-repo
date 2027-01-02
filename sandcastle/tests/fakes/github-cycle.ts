import assert from "node:assert/strict";
import { cutOff, pageOf, timedOut } from "./answers.ts";

type Fields = Record<string, unknown>;

type FakeNumbered = { number: number; title: string };

type FakePull = FakeNumbered & {
  body: string;
  branch: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  closedAt: string | null;
  labels: string[];
  commits: { by: string | null; at: string; headline: string; helpedBy?: string }[];
  reviewComments: Fields[];
  timeline: Fields[];
  diff: string | { tooLargeMessage: string };
};

type FakeLink = FakeNumbered & { state: "OPEN" | "CLOSED" };

type FakeTicket = FakeNumbered & {
  body: string;
  labels: string[];
  edits: { by: string | null; at: string; body: string }[];
  parent: (FakeNumbered & { body: string }) | null;
  subIssues: FakeLink[];
  blockedBy: FakeLink[];
  blocking: FakeLink[];
  timeline: Fields[];
};

export type FakeCycle = {
  repo: string;
  oldName?: string;
  failsNextQuery?: boolean;
  refusesNextQuery?: { type?: string; path?: string[]; message: string };
  pull: FakePull;
  tickets: FakeTicket[];
  isHidden: boolean;
  broken?: { answer: string; how: "timeout" | "cut-off" | "misshapen" };
};

export const at = (time: string): string => `2026-12-23T${time}:00Z`;

export const newTicket = (number: number, title: string): FakeTicket => ({
  number,
  title,
  body: "Skip them.",
  labels: [],
  edits: [],
  parent: null,
  subIssues: [],
  blockedBy: [],
  blocking: [],
  timeline: [],
});

export const newCycle = (): FakeCycle & { ticket: FakeTicket } => {
  const ticket = newTicket(7, "Poll skips closed issues");
  const pull: FakePull = {
    number: 9,
    title: "Skip closed issues",
    body: "The poll skips them.",
    branch: "agent/implement/issue-7",
    state: "MERGED",
    closedAt: at("15:00"),
    labels: [],
    commits: [],
    reviewComments: [],
    timeline: [],
    diff: "diff --git a/poll.py b/poll.py\n",
  };
  return { repo: "acme/shop", pull, ticket, tickets: [ticket], isHidden: false };
};

export const commented = (by: string, time: string, body: string): Fields => ({
  event: "commented",
  actor: { login: by },
  user: { login: by },
  created_at: at(time),
  body,
});

export const committed = (by: string, time: string): Fields => ({
  event: "committed",
  author: { name: by, date: at(time) },
});

export const reviewComment = (
  by: string | null,
  time: string,
  { path, body }: { path: string; body: string },
): Fields => ({ user: by && { login: by }, created_at: at(time), path, body });

type Request = { url: string; sent: any; accept: string | null };

const DIFF_TYPE = /^application\/vnd\.github(\.v3)?\.diff$/;

const PULL_PATH = /^\/repos\/(.+)\/pulls\/(\d+)$/;

const LIST_PATH = /^\/repos\/(.+)\/(issues|pulls)\/(\d+)\/(timeline|comments)$/;

const nodes = (values: unknown[]): object => ({ nodes: values });

const notFound = (path: string[], message: string): object => ({
  data: path.length === 1 ? { repository: null } : { repository: { [path[1] ?? ""]: null } },
  errors: [{ type: "NOT_FOUND", path, locations: [{ line: 1, column: 1 }], message }],
});

const pullAnswer = (repo: string, pull: FakePull): object => ({
  repository: { nameWithOwner: repo },
  number: pull.number,
  title: pull.title,
  body: pull.body,
  url: `https://github.com/${repo}/pull/${pull.number}`,
  state: pull.state,
  mergedAt: pull.state === "MERGED" ? pull.closedAt : null,
  closedAt: pull.closedAt,
  headRefName: pull.branch,
  labels: nodes(pull.labels.map((name) => ({ name }))),
  commits: nodes(
    pull.commits.map(({ by, at, headline, helpedBy }, index) => ({
      commit: {
        oid: `${index}`.padStart(40, "c"),
        messageHeadline: headline,
        committedDate: at,
        authors: nodes([
          { name: by, user: null },
          ...(helpedBy ? [{ name: `${helpedBy} (bot)`, user: { login: helpedBy } }] : []),
        ]),
      },
    })),
  ),
});

const ticketAnswer = (ticket: FakeTicket): object => ({
  number: ticket.number,
  title: ticket.title,
  body: ticket.body,
  state: "CLOSED",
  labels: nodes(ticket.labels.map((name) => ({ name }))),
  userContentEdits: nodes(
    ticket.edits.map(({ by, at, body }) => ({
      createdAt: at,
      editor: by && { login: by },
      diff: body,
    })),
  ),
  parent: ticket.parent,
  subIssues: nodes(ticket.subIssues),
  blockedBy: nodes(ticket.blockedBy),
  blocking: nodes(ticket.blocking),
});

type Selection = { [field: string]: { args: string; fields: Selection } };

function selectionIn(tokens: string[]): Selection {
  const selection: Selection = {};
  for (let token = tokens.shift(); token && token !== "}"; token = tokens.shift()) {
    const [, field = "", args = ""] = /^(\w+)(.*)$/.exec(token) ?? [];
    const isNested = tokens[0] === "{";
    if (isNested) tokens.shift();
    selection[field] = { args, fields: isNested ? selectionIn(tokens) : {} };
  }
  return selection;
}

function limited(value: unknown, args: string): unknown {
  const [, end, count] = /\b(first|last):(\d+)/.exec(args) ?? [];
  if (!count || value === null || typeof value !== "object" || !("nodes" in value)) return value;
  assert.ok(Array.isArray(value.nodes));
  const { nodes: all } = value;
  return nodes(end === "first" ? all.slice(0, Number(count)) : all.slice(-Number(count)));
}

function select(value: unknown, selection: Selection): unknown {
  if (Array.isArray(value)) return value.map((item) => select(item, selection));
  if (value === null || typeof value !== "object") return value;
  const found = new Map(Object.entries(value));
  return Object.fromEntries(
    Object.entries(selection).map(([field, { args, fields }]) => {
      assert.ok(found.has(field), `GitHub's fake has no field ${field}`);
      return [field, select(limited(found.get(field), args), fields)];
    }),
  );
}

function onlyAsked(data: object, query: string): unknown {
  const [, ...tokens] = query.match(/\w+(\([^)]*\))?|[{}]/g) ?? [];
  return select(data, selectionIn(tokens.slice(1)));
}

export function brokenAnswerOr(
  { broken }: FakeCycle,
  name: string,
  { misshapen, answer }: { misshapen: unknown; answer: () => Response },
): Response {
  if (broken?.answer !== name) return answer();
  if (broken.how === "timeout") return timedOut();
  return broken.how === "cut-off" ? cutOff(200) : Response.json(misshapen);
}

function queried(cycle: FakeCycle, { query, variables }: any): Response {
  const { owner, name, number } = variables;
  const repo = `${owner}/${name}`;
  assert.ok([cycle.repo, cycle.oldName].includes(repo), repo);
  if (cycle.refusesNextQuery) {
    const error = cycle.refusesNextQuery;
    cycle.refusesNextQuery = undefined;
    return Response.json({ data: null, errors: [error] });
  }
  if (cycle.failsNextQuery) {
    cycle.failsNextQuery = false;
    const message = "Something went wrong while executing your query. Please try again.";
    return Response.json({ data: null, errors: [{ message }] });
  }
  const isPull = /\bpullRequest\(/.test(query);
  const pull = number === cycle.pull.number ? cycle.pull : undefined;
  const ticket = cycle.tickets.find((each) => each.number === number);
  const [field, type, found] = isPull
    ? (["pullRequest", "a PullRequest", pull && pullAnswer(cycle.repo, pull)] as const)
    : (["issue", "an Issue", ticket && ticketAnswer(ticket)] as const);
  return brokenAnswerOr(cycle, `${isPull ? "PR" : "ticket"} #${number}`, {
    misshapen: { data: {} },
    answer() {
      if (cycle.isHidden) {
        const message = `Could not resolve to a Repository with the name '${repo}'.`;
        return Response.json(notFound(["repository"], message));
      }
      if (!found) {
        const message = `Could not resolve to ${type} with the number of ${number}.`;
        return Response.json(notFound(["repository", field], message));
      }
      return Response.json({ data: onlyAsked({ repository: { [field]: found } }, query) });
    },
  });
}

function listed(cycle: FakeCycle, { url }: Request): Response | undefined {
  const [, repo, kind, id, list] = LIST_PATH.exec(new URL(url).pathname) ?? [];
  if (!list || ![cycle.repo, cycle.oldName].includes(repo)) return undefined;
  const number = Number(id);
  const isPull = number === cycle.pull.number;
  const target = isPull ? cycle.pull : cycle.tickets.find((each) => each.number === number);
  if (!target || (kind === "issues") !== (list === "timeline")) return undefined;
  const items = list === "timeline" ? target.timeline : cycle.pull.reviewComments;
  const what = list === "timeline" ? "timeline" : "review comments";
  const { shown, headers } = pageOf(items, url);
  return brokenAnswerOr(cycle, `the ${what} of ${isPull ? "PR" : "ticket"} #${number}`, {
    misshapen: [{}],
    answer: () => Response.json(shown, { headers }),
  });
}

function diffed(cycle: FakeCycle, { url, accept }: Request): Response | undefined {
  const [, repo, id] = PULL_PATH.exec(new URL(url).pathname) ?? [];
  if (repo !== cycle.repo || !DIFF_TYPE.test(accept ?? "")) return undefined;
  const { number, diff } = cycle.pull;
  if (Number(id) !== number) return Response.json({ message: "Not Found" }, { status: 404 });
  return brokenAnswerOr(cycle, `the diff of PR #${number}`, {
    misshapen: {},
    answer() {
      if (typeof diff === "string") {
        const headers = { "content-type": "application/vnd.github.diff; charset=utf-8" };
        return new Response(diff, { headers });
      }
      const errors = [{ resource: "PullRequest", field: "diff", code: "too_large" }];
      return Response.json({ message: diff.tooLargeMessage, errors }, { status: 406 });
    },
  });
}

export const cycleAnswer = (cycle: FakeCycle, request: Request): Response | undefined =>
  new URL(request.url).pathname === "/graphql"
    ? queried(cycle, request.sent)
    : (diffed(cycle, request) ?? listed(cycle, request));
