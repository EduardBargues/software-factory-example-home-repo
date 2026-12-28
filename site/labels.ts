import type { NumberName } from "./records/interface.ts";

type Label = {
  question: string;
  unit: string;
  column: string;
  isPercentage: boolean;
  format: (value: number) => string;
};

const decimal = (value: number): string => value.toLocaleString("en", { maximumFractionDigits: 1 });
const percentage = (value: number): string => `${decimal(value)}%`;
const dollars = (value: number): string =>
  value.toLocaleString("en", { style: "currency", currency: "USD" });

export const MISSING = "–";

export const LABELS: Record<NumberName, Label> = {
  stops: {
    question: "How often does a ticket stop for the human?",
    unit: "stops per ticket",
    column: "Stops",
    isPercentage: false,
    format: decimal,
  },
  coverage: {
    question: "How much of the code do the tests run?",
    unit: "coverage",
    column: "Coverage",
    isPercentage: true,
    format: percentage,
  },
  mutation_score: {
    question: "Would the tests notice if the code broke?",
    unit: "mutation score, whole repo",
    column: "Mutation score",
    isPercentage: true,
    format: percentage,
  },
  changed_mutation_score: {
    question: "Would they notice in the lines a ticket changed?",
    unit: "mutation score, changed lines",
    column: "Changed lines",
    isPercentage: true,
    format: percentage,
  },
  failed_runs: {
    question: "Does a run finish with a usable result?",
    unit: "failed runs per ticket",
    column: "Failed runs",
    isPercentage: false,
    format: decimal,
  },
  agent_minutes: {
    question: "How long do agents work on a ticket?",
    unit: "agent minutes per ticket",
    column: "Agent minutes",
    isPercentage: false,
    format: decimal,
  },
  cost_usd: {
    question: "What does a merged ticket cost?",
    unit: "per merged ticket",
    column: "Cost",
    isPercentage: false,
    format: dollars,
  },
};

export const written = (name: NumberName, value: number | null, isAtLeast = false): string =>
  value === null ? MISSING : `${isAtLeast ? "≥ " : ""}${LABELS[name].format(value)}`;

export const dateOf = (finishedAt: string): string =>
  new Date(finishedAt).toLocaleDateString("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const nameOf = (repo: string): string => repo.split("/")[1] ?? repo;
