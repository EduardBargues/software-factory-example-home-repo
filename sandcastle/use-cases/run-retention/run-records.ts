import { z } from "zod";
import type { CloudRunEnd, RunOutcome } from "./keep.ts";

const TASKS = {
  explore: { targets: ["issue"], outcomes: ["verdict"] },
  implement: { targets: ["issue"], outcomes: ["committed", "pr-opened"] },
  review: { targets: ["pr"], outcomes: ["review-ready", "review-blocked"] },
  retro: { targets: ["pr", "issue"], outcomes: ["report"] },
} as const satisfies Record<
  string,
  { targets: readonly CloudRunEnd["target"]["kind"][]; outcomes: readonly RunOutcome[] }
>;

const OUTCOMES: readonly RunOutcome[] = [
  ...Object.values(TASKS).flatMap(({ outcomes }) => outcomes),
  "failure",
];
const HTML = /<\/?[A-Za-z!][^>]*>/;
const LOCAL_PATH =
  /(?:^|[\s`'"(])(?:\/Users\/|\/home\/|\/private\/|\/var\/folders\/|~\/)|\.sandcastle\/worktrees/;
export const leaksIn = (text: string): string[] => [
  ...(HTML.test(text) ? ["HTML is not allowed"] : []),
  ...(LOCAL_PATH.test(text) ? ["it holds a local path"] : []),
];

const positive = z.int().min(1);
export const validEnd = z.object({
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "must be owner/name"),
  target: z.object({ kind: z.enum(["issue", "pr"]), number: positive }),
  workflowRun: z.object({ id: positive, attempt: positive }),
  jobStatus: z.enum(["success", "failure", "cancelled"]),
  reportedOutcome: z.enum(OUTCOMES).optional(),
  outcomeDetail: z.string(),
  postedToGithub: z.boolean(),
});

export const validAgentRecord = z.object({
  task: z.enum(Object.keys(TASKS) as (keyof typeof TASKS)[]),
  model: z
    .string()
    .refine(
      (model) => model && !leaksIn(model).length,
      "must be a model id, without HTML or paths",
    ),
  started_at: z.iso.datetime(),
  duration_ms: z.int().min(0).optional(),
  exit_code: z.int().optional(),
});

export type AgentRecord = z.infer<typeof validAgentRecord>;
export function mismatchesWith(task: AgentRecord["task"], end: CloudRunEnd): string[] {
  const { targets, outcomes } = TASKS[task];
  const allowed: readonly RunOutcome[] = [...outcomes, "failure"];
  const problems: string[] = [];
  if (!(targets as readonly string[]).includes(end.target.kind)) {
    problems.push(`target.kind: ${task} can't run on a ${end.target.kind}`);
  }
  if (end.reportedOutcome && !allowed.includes(end.reportedOutcome)) {
    problems.push(`reportedOutcome: ${task} ends in ${allowed.join(" or ")}`);
  }
  return problems;
}
export function outcomeOf(
  agent: AgentRecord,
  end: CloudRunEnd,
): { outcome: RunOutcome; detail: string } {
  const failure = (detail: string) => ({ outcome: "failure" as const, detail });
  const { reportedOutcome: outcome, outcomeDetail: detail, jobStatus } = end;
  if (agent.exit_code === undefined) {
    return failure("the agent did not finish (timed out or cancelled)");
  }
  if (agent.exit_code !== 0) return failure(`the agent exited with code ${agent.exit_code}`);
  if (!outcome) return failure("the job reported no outcome");
  if (outcome === "failure") return failure(detail || "the job failed");
  if (jobStatus !== "success") {
    return failure(`the job ended ${jobStatus} after the agent ran (${outcome}: ${detail})`);
  }
  return { outcome, detail };
}
