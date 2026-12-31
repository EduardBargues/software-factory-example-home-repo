import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { REDACTION_MARKERS, addCounts, redact } from "./redaction.ts";
import type { SecretKind } from "./redaction.ts";
import { cleanTranscript, usageIn } from "./transcript.ts";

export type RunOutcome =
  | "verdict"
  | "committed"
  | "pr-opened"
  | "review-ready"
  | "review-blocked"
  | "report"
  | "failure";

export type CloudRunEnd = {
  repo: string;
  target: { kind: "issue" | "pr"; number: number };
  workflowRun: { id: number; attempt: number };
  jobStatus: "success" | "failure" | "cancelled";
  reportedOutcome?: RunOutcome;
  outcomeDetail: string;
  postedToGithub: boolean;
};

export type RunRetentionDependencies = {
  recordedRunFolder: string;
  artifactFolder: string;
  now: () => Date;
};

export type RunRetentionRefusal =
  | { reason: "invalid-run-end"; problems: readonly string[] }
  | { reason: "invalid-agent-record"; problems: readonly string[] }
  | { reason: "unsafe-outcome-detail"; problems: readonly string[] }
  | { reason: "unredactable-transcript"; problems: readonly string[] };

export type RunRetentionFailure =
  | { reason: "unreadable-recorded-run"; fileName: string; error: string }
  | { reason: "unwritable-artifact"; error: string };

export type RunRetention =
  | {
      result: "kept";
      artifactName: string;
      retentionDays: number;
      redactedSecrets: Partial<Record<SecretKind, number>>;
    }
  | { result: "refused"; refusal: RunRetentionRefusal }
  | { result: "failed"; failure: RunRetentionFailure };

export type KeepRun = (end: CloudRunEnd, dependencies: RunRetentionDependencies) => RunRetention;

const RETENTION_DAYS = 30;
const DETAIL_LIMIT = 300;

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

const leaksIn = (text: string): string[] => [
  ...(HTML.test(text) ? ["HTML is not allowed"] : []),
  ...(LOCAL_PATH.test(text) ? ["it holds a local path"] : []),
];

const positive = z.int().min(1);

const validEnd = z.object({
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "must be owner/name"),
  target: z.object({ kind: z.enum(["issue", "pr"]), number: positive }),
  workflowRun: z.object({ id: positive, attempt: positive }),
  jobStatus: z.enum(["success", "failure", "cancelled"]),
  reportedOutcome: z.enum(OUTCOMES).optional(),
  outcomeDetail: z.string(),
  postedToGithub: z.boolean(),
});

const validAgentRecord = z.object({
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

type AgentRecord = z.infer<typeof validAgentRecord>;

class NotKept extends Error {
  readonly retention: RunRetention;

  constructor(retention: RunRetention) {
    super(retention.result);
    this.retention = retention;
  }
}

function refuseIfAny(reason: RunRetentionRefusal["reason"], problems: readonly string[]): void {
  if (problems.length) throw new NotKept({ result: "refused", refusal: { reason, problems } });
}

const fail = (failure: RunRetentionFailure): never => {
  throw new NotKept({ result: "failed", failure });
};

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const problemsIn = (error: z.ZodError | undefined): string[] =>
  error?.issues.map(({ path, message }) => `${path.join(".") || "record"}: ${message}`) ?? [];

function readRecorded(folder: string, fileName: string): string {
  try {
    return readFileSync(join(folder, fileName), "utf8");
  } catch (error) {
    return fail({ reason: "unreadable-recorded-run", fileName, error: messageOf(error) });
  }
}

function parsedAgentRecord(text: string): AgentRecord {
  let record: unknown;
  try {
    record = JSON.parse(text);
  } catch {
    refuseIfAny("invalid-agent-record", ["the agent's record is not valid JSON"]);
  }
  const { data, error } = validAgentRecord.safeParse(record);
  refuseIfAny("invalid-agent-record", problemsIn(error));
  return data as AgentRecord;
}

function mismatchesWith(task: AgentRecord["task"], end: CloudRunEnd): string[] {
  const { targets, outcomes } = TASKS[task];
  const allowed: readonly RunOutcome[] = [...outcomes, "failure"];
  const problems: string[] = [];
  if (!(targets as readonly string[]).includes(end.target.kind)) {
    problems.push(`target.kind: ${task} runs on a ${targets.join(" or ")}`);
  }
  if (end.reportedOutcome && !allowed.includes(end.reportedOutcome)) {
    problems.push(`reportedOutcome: ${task} ends in ${allowed.join(" or ")}`);
  }
  return problems;
}

function outcomeOf(agent: AgentRecord, end: CloudRunEnd): { outcome: RunOutcome; detail: string } {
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

function writeBothOrNeither(folder: string, summary: unknown, transcript: string): void {
  const files = {
    [join(folder, "run-summary.json")]: `${JSON.stringify(summary, null, 2)}\n`,
    [join(folder, "transcript.jsonl")]: transcript,
  };
  try {
    for (const [file, text] of Object.entries(files)) writeFileSync(file, text);
  } catch (error) {
    for (const file of Object.keys(files)) rmSync(file, { recursive: true, force: true });
    fail({ reason: "unwritable-artifact", error: messageOf(error) });
  }
}

const keepOrThrow: KeepRun = (end, { recordedRunFolder, artifactFolder, now }) => {
  refuseIfAny("invalid-run-end", problemsIn(validEnd.safeParse(end).error));
  const agent = parsedAgentRecord(readRecorded(recordedRunFolder, "agent.json"));
  refuseIfAny("invalid-run-end", mismatchesWith(agent.task, end));
  const recorded = readRecorded(recordedRunFolder, "transcript.jsonl");

  const { outcome, detail: fullDetail } = outcomeOf(agent, end);
  const redactedDetail = redact(fullDetail);
  const detail = redactedDetail.text.slice(0, DETAIL_LIMIT);
  refuseIfAny("unsafe-outcome-detail", [
    ...redactedDetail.leftovers,
    ...leaksIn(detail.replaceAll(REDACTION_MARKERS, "")),
  ]);
  const transcript = cleanTranscript(recorded);
  refuseIfAny("unredactable-transcript", transcript.leftovers);

  const summary = {
    schema_version: 1,
    task: agent.task,
    runner: "cloud",
    repo: end.repo,
    target: end.target,
    model: agent.model,
    started_at: agent.started_at,
    duration_ms: agent.duration_ms ?? Math.max(0, now().getTime() - Date.parse(agent.started_at)),
    outcome,
    detail,
    posted: end.postedToGithub,
    ...usageIn(recorded),
  };
  writeBothOrNeither(artifactFolder, summary, transcript.text);
  const { id, attempt } = end.workflowRun;
  return {
    result: "kept",
    artifactName: `run-${agent.task}-${end.target.number}-${id}-${attempt}`,
    retentionDays: RETENTION_DAYS,
    redactedSecrets: addCounts(redactedDetail.secrets, transcript.secrets),
  };
};

export const keepRun: KeepRun = (end, dependencies) => {
  try {
    return keepOrThrow(end, dependencies);
  } catch (error) {
    if (error instanceof NotKept) return error.retention;
    throw error;
  }
};
