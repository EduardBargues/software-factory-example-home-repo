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

export const loadRecords: LoadRecords = () => {
  throw new Error("not implemented");
};
