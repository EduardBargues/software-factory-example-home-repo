import type {
  NumberName,
  TaskName,
  TaskNumberName,
  TaskRateName,
  TimePart,
} from "./records/interface.ts";

export type Label = {
  name: string;
  isPercentage: boolean;
  isHigherBetter: boolean;
  format: (value: number) => string;
};

export const decimal = (value: number): string =>
  value.toLocaleString("en", { maximumFractionDigits: 1 });
const percentage = (value: number): string => `${decimal(value)}%`;
export const dollars = (value: number): string =>
  value.toLocaleString("en", { style: "currency", currency: "USD" });

export const MISSING = "–";

const count = (name: string): Label => ({
  name,
  isPercentage: false,
  isHigherBetter: false,
  format: decimal,
});
const score = (name: string): Label => ({
  name,
  isPercentage: true,
  isHigherBetter: true,
  format: percentage,
});
const cost = (name: string): Label => ({ ...count(name), format: dollars });

export const LABELS: Record<NumberName, Label> = {
  stops: count("Stops per ticket"),
  coverage: score("Coverage"),
  mutation_score: score("Mutation score, whole repo"),
  changed_mutation_score: score("Mutation score, changed lines"),
  failed_runs: count("Failed runs per ticket"),
  agent_minutes: count("Agent minutes per ticket"),
  cost_usd: cost("Cost per merged ticket"),
};

export const TASKS: TaskName[] = ["explore", "implement", "review", "retro"];

export const TASK_LABELS: Record<TaskNumberName, Label> = {
  cost_usd: cost("Cost per merged ticket"),
  agent_minutes: count("Agent minutes per ticket"),
  runs: count("Runs per ticket"),
  failed_runs: count("Failed runs per ticket"),
  stops: count("Stops per ticket"),
};

export const TASK_RATE_LABELS: Record<TaskRateName, Label> = {
  success_rate: score("Success rate"),
};

export const TIME_LABELS: Record<TimePart, string> = {
  before_start: "Before the first run",
  working: "Agents working",
  waiting_for_human: "Waiting for a person",
  between_runs: "Between runs",
};

export const written = ({ format }: Label, value: number | null, isAtLeast = false): string =>
  value === null ? MISSING : `${isAtLeast ? "≥ " : ""}${format(value)}`;

export const counted = (amount: number, noun: string): string =>
  `${amount} ${noun}${amount === 1 ? "" : "s"}`;

export function duration(minutes: number): string {
  const whole = Math.round(minutes);
  const [days, hours, rest] = [Math.floor(whole / 1440), Math.floor(whole / 60) % 24, whole % 60];
  if (days > 0) return `${days} d ${hours} h`;
  if (hours > 0) return `${hours} h ${rest} min`;
  return whole === 0 && minutes > 0 ? "< 1 min" : `${rest} min`;
}

export const dateOf = (finishedAt: string): string =>
  new Date(finishedAt).toLocaleDateString("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

export const nameOf = (repo: string): string => repo.split("/")[1] ?? repo;
