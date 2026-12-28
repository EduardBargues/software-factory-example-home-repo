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

type LoadedFile = { repo: LoadedRepo; tickets: Ticket[] };

const numberOrNull = (value: unknown): number | null => (typeof value === "number" ? value : null);

const numbersOf = (record: Record<string, unknown>): Ticket["numbers"] =>
  Object.fromEntries(
    NUMBER_NAMES.map((name) => [name, numberOrNull(record[name])]),
  ) as Ticket["numbers"];

function parseTicket(repo: ChildRepo, line: string): Ticket {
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
    numbers: numbersOf(record),
  };
}

function parseTickets(repo: ChildRepo, text: string): Ticket[] {
  const lines = text.split("\n").filter(Boolean);
  return lines.map((line, index) => {
    try {
      return parseTicket(repo, line);
    } catch {
      throw new Error(`line ${index + 1} is not a ticket record`);
    }
  });
}

async function readTickets(repo: ChildRepo, github: typeof fetch): Promise<Ticket[]> {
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
  const files = await Promise.all(repos.map((repo) => loadRepo(repo, github)));
  return {
    repos: files.map(({ repo }) => repo),
    tickets: files
      .flatMap(({ tickets }) => tickets)
      .toSorted((one, other) => Date.parse(one.finishedAt) - Date.parse(other.finishedAt)),
  };
};
