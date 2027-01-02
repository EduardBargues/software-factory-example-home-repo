import { readCauses } from "./causes.ts";
export type ChildRepo = `${string}/${string}`;

export type RecordsDependencies = { github: typeof fetch };

export type NumberName =
  | "stops"
  | "coverage"
  | "mutation_score"
  | "changed_mutation_score"
  | "failed_runs"
  | "agent_minutes"
  | "cost_usd";

export type TaskName = "explore" | "implement" | "review" | "retro";

export type TaskNumberName = "stops" | "runs" | "failed_runs" | "agent_minutes" | "cost_usd";

export type TaskNumbers = { models: string[]; numbers: Record<TaskNumberName, number | null> };

export type TimePart = "before_start" | "working" | "waiting_for_human" | "between_runs";

export type TimeSpent = Record<TimePart, number>;

export type RunSpan = { startedAt: number; finishedAt: number };

export type Ticket = {
  repo: ChildRepo;
  ticket: number;
  ticketUrl: string;
  pr: number;
  prUrl: string;
  outcome: "merged" | "closed";
  finishedAt: string;
  costComplete: boolean;
  numbers: Record<NumberName, number | null>;
  tasks: Record<TaskName, TaskNumbers>;
  minutesSpent: TimeSpent | null;
  causedBug: boolean | null;
  runSpans: RunSpan[] | null;
};

export type LoadedRepo =
  | { repo: ChildRepo; result: "loaded" }
  | { repo: ChildRepo; result: "no-records" }
  | { repo: ChildRepo; result: "failed"; error: string };

export type LoadedRecords = { repos: LoadedRepo[]; tickets: Ticket[] };

export type LoadRecords = (
  repos: ChildRepo[],
  dependencies: RecordsDependencies,
) => Promise<LoadedRecords>;

export const NUMBER_NAMES: NumberName[] = [
  "stops",
  "coverage",
  "mutation_score",
  "changed_mutation_score",
  "failed_runs",
  "agent_minutes",
  "cost_usd",
];

export const TASK_NAMES: TaskName[] = ["explore", "implement", "review", "retro"];

export const TASK_NUMBER_NAMES: TaskNumberName[] = [
  "stops",
  "runs",
  "failed_runs",
  "agent_minutes",
  "cost_usd",
];

export const TIME_PARTS: TimePart[] = [
  "before_start",
  "working",
  "waiting_for_human",
  "between_runs",
];

type RecordedTicket = Omit<Ticket, "causedBug">;

type LoadedFile = { repo: LoadedRepo; tickets: RecordedTicket[] };

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const numbersIn = <Name extends string>(names: Name[], source: Record<string, unknown>) =>
  Object.fromEntries(
    names.map((name) => [name, typeof source[name] === "number" ? source[name] : null]),
  ) as Record<Name, number | null>;

function taskIn(tasks: unknown, name: TaskName): TaskNumbers {
  const task = isObject(tasks) && isObject(tasks[name]) ? tasks[name] : {};
  const models = Array.isArray(task.models) ? task.models.map(String) : [];
  return { models, numbers: numbersIn(TASK_NUMBER_NAMES, task) };
}

function timeIn(elapsed: unknown): TimeSpent | null {
  if (!isObject(elapsed)) return null;
  const spent = numbersIn(TIME_PARTS, elapsed);
  return TIME_PARTS.every((part) => spent[part] !== null) ? (spent as TimeSpent) : null;
}

export const DAY = 24 * 60 * 60 * 1000;
const FARTHEST_RUN = 90 * DAY;

const momentIn = (moment: unknown): number =>
  typeof moment === "string" ? Date.parse(moment) : Number.NaN;

function spansIn(spans: unknown, ticketFinished: number): RunSpan[] | null {
  if (!Array.isArray(spans)) return null;
  const read = spans.map((span) => ({
    startedAt: momentIn(span?.started_at),
    finishedAt: momentIn(span?.finished_at),
  }));
  const moments = read.flatMap(({ startedAt, finishedAt }) => [startedAt, finishedAt]);
  const isNear = (moment: number): boolean => Math.abs(moment - ticketFinished) <= FARTHEST_RUN;
  return moments.every(isNear) ? read : null;
}

function parseTicket(repo: ChildRepo, line: string): RecordedTicket {
  const record: Record<string, unknown> = JSON.parse(line);
  const { ticket, pr, outcome, finished_at: finishedAt } = record;
  if (
    typeof ticket !== "number" ||
    typeof pr !== "number" ||
    (outcome !== "merged" && outcome !== "closed") ||
    typeof finishedAt !== "string" ||
    Number.isNaN(Date.parse(finishedAt))
  ) {
    throw new Error("a required field is missing");
  }
  return {
    repo,
    ticket,
    ticketUrl: `https://github.com/${repo}/issues/${ticket}`,
    pr,
    prUrl: `https://github.com/${repo}/pull/${pr}`,
    outcome,
    finishedAt,
    costComplete: record.cost_complete === true,
    numbers: numbersIn(NUMBER_NAMES, record),
    tasks: {
      explore: taskIn(record.tasks, "explore"),
      implement: taskIn(record.tasks, "implement"),
      review: taskIn(record.tasks, "review"),
      retro: taskIn(record.tasks, "retro"),
    },
    minutesSpent: timeIn(record.elapsed_minutes),
    runSpans: spansIn(record.run_spans, Date.parse(finishedAt)),
  };
}

function parseTickets(repo: ChildRepo, text: string): RecordedTicket[] {
  const lines = text.split("\n").filter(Boolean);
  return lines.map((line, index) => {
    try {
      return parseTicket(repo, line);
    } catch {
      throw new Error(`line ${index + 1} is not a ticket record`);
    }
  });
}

async function readTickets(repo: ChildRepo, github: typeof fetch): Promise<RecordedTicket[]> {
  const url = `https://raw.githubusercontent.com/${repo}/metrics/ticket-records.jsonl`;
  const response = await github(url);
  if (response.status === 404) return [];
  if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
  return parseTickets(repo, await response.text());
}

async function loadRepo(repo: ChildRepo, github: typeof fetch): Promise<LoadedFile> {
  try {
    const tickets = await readTickets(repo, github);
    return { repo: { repo, result: tickets.length > 0 ? "loaded" : "no-records" }, tickets };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { repo: { repo, result: "failed", error: reason }, tickets: [] };
  }
}

export const loadRecords: LoadRecords = async (repos, { github }) => {
  const [files, causes] = await Promise.all([
    Promise.all(repos.map((repo) => loadRepo(repo, github))),
    readCauses(repos, github),
  ]);
  return {
    repos: files.map(({ repo }) => repo),
    tickets: files
      .flatMap(({ tickets }) => tickets)
      .map((ticket) => ({
        ...ticket,
        causedBug: causes?.has(ticket.repo, ticket.ticket) ?? null,
      }))
      .toSorted((one, other) => Date.parse(one.finishedAt) - Date.parse(other.finishedAt)),
  };
};
