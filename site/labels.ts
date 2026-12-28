import type { NumberName, TaskName, TaskNumberName } from "./records/interface.ts";

export type Label = {
  question: string;
  unit: string;
  isPercentage: boolean;
  format: (value: number) => string;
};

export const decimal = (value: number): string =>
  value.toLocaleString("en", { maximumFractionDigits: 1 });
const percentage = (value: number): string => `${decimal(value)}%`;
export const dollars = (value: number): string =>
  value.toLocaleString("en", { style: "currency", currency: "USD" });

export const MISSING = "–";

export const LABELS: Record<NumberName, Label> = {
  stops: {
    question: "How often does a ticket stop for the human?",
    unit: "stops per ticket",
    isPercentage: false,
    format: decimal,
  },
  coverage: {
    question: "How much of the code do the tests run?",
    unit: "coverage",
    isPercentage: true,
    format: percentage,
  },
  mutation_score: {
    question: "Would the tests notice if the code broke?",
    unit: "mutation score, whole repo",
    isPercentage: true,
    format: percentage,
  },
  changed_mutation_score: {
    question: "Would they notice in the lines a ticket changed?",
    unit: "mutation score, changed lines",
    isPercentage: true,
    format: percentage,
  },
  failed_runs: {
    question: "Does a run finish with a usable result?",
    unit: "failed runs per ticket",
    isPercentage: false,
    format: decimal,
  },
  agent_minutes: {
    question: "How long do agents work on a ticket?",
    unit: "agent minutes per ticket",
    isPercentage: false,
    format: decimal,
  },
  cost_usd: {
    question: "What does a merged ticket cost?",
    unit: "per merged ticket",
    isPercentage: false,
    format: dollars,
  },
};

export const TASKS: TaskName[] = ["explore", "implement", "review", "retro"];

export const TASK_LABELS: Record<TaskNumberName, Label> = {
  stops: {
    question: "Which task stops for the human?",
    unit: "stops per ticket",
    isPercentage: false,
    format: decimal,
  },
  runs: {
    question: "How many runs does each task need?",
    unit: "runs per ticket",
    isPercentage: false,
    format: decimal,
  },
  failed_runs: {
    question: "Which task fails?",
    unit: "failed runs per ticket",
    isPercentage: false,
    format: decimal,
  },
  agent_minutes: {
    question: "Where do the agent minutes go?",
    unit: "agent minutes per ticket",
    isPercentage: false,
    format: decimal,
  },
  cost_usd: {
    question: "Where do the dollars go?",
    unit: "per merged ticket",
    isPercentage: false,
    format: dollars,
  },
};

export const written = ({ format }: Label, value: number | null, isAtLeast = false): string =>
  value === null ? MISSING : `${isAtLeast ? "≥ " : ""}${format(value)}`;

export const dateOf = (finishedAt: string): string =>
  new Date(finishedAt).toLocaleDateString("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const nameOf = (repo: string): string => repo.split("/")[1] ?? repo;
