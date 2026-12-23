import { z } from "zod";
import { leakErrors, zodErrors } from "./report-core.ts";
import { TASKS, checkRunSummary, usageFromSession } from "./run-summary.ts";
import type { RunSummary } from "./run-summary.ts";

export const RETENTION_DAYS = 30;

const SECRETS: readonly (readonly [string, RegExp])[] = [
  ["anthropic", /sk-ant-[A-Za-z0-9_-]+/g],
  ["github", /(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ["slack", /(?:xox[abeoprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,})/g],
  ["aws", /(?:AKIA|ASIA)[0-9A-Z]{16}/g],
  ["jwt", /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
  ["private-key", /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g],
];

const UNREDACTABLE: readonly (readonly [string, RegExp])[] = [
  ["a private key with no end marker", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

export type Redaction = {
  text: string;
  redacted: Record<string, number>;
  unredactable: string[];
};

export function redactSecrets(input: string): Redaction {
  const redacted: Record<string, number> = {};
  let text = input;
  for (const [kind, re] of SECRETS) {
    text = text.replace(re, () => {
      redacted[kind] = (redacted[kind] ?? 0) + 1;
      return `<redacted:${kind}>`;
    });
  }
  const unredactable = UNREDACTABLE.filter(([, re]) => re.test(text)).map(([what]) => what);
  return { text, redacted, unredactable };
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

function trimEntry(entry: Record<string, unknown>): Record<string, unknown> {
  const { tool_use_result: _copy, ...rest } = entry;
  const m = rest.message;
  if (!isObj(m) || !Array.isArray(m.content)) return rest;
  const content = m.content.map((c: unknown) => {
    if (!isObj(c) || c.type !== "thinking") return c;
    const { signature: _opaque, ...kept } = c;
    return kept;
  });
  return { ...rest, message: { ...m, content } };
}

export function trimTranscript(jsonl: string): string {
  return jsonl
    .split("\n")
    .map((line) => {
      let entry: unknown;
      try {
        entry = JSON.parse(line);
      } catch {
        return line;
      }
      return isObj(entry) ? JSON.stringify(trimEntry(entry)) : line;
    })
    .join("\n");
}

const agentRunSchema = z.object({
  task: z.enum(TASKS),
  model: z.string().min(1),
  started_at: z.iso.datetime(),
  duration_ms: z.int().min(0).optional(),
  exit_code: z.int().optional(),
});

export type AgentRun = z.infer<typeof agentRunSchema>;

export type JobEnd = {
  repo: string;
  target: RunSummary["target"];
  outcome: string;
  detail: string;
  posted: boolean;
  jobStatus: string;
};

function finish(agent: AgentRun, end: JobEnd): { outcome: RunSummary["outcome"]; detail: string } {
  if (agent.exit_code === undefined) {
    return { outcome: "failure", detail: "the agent did not finish (timed out or cancelled)" };
  }
  if (agent.exit_code !== 0) {
    return { outcome: "failure", detail: `the agent exited with code ${agent.exit_code}` };
  }
  if (!end.outcome) return { outcome: "failure", detail: "the job reported no outcome" };
  const outcome = end.outcome as RunSummary["outcome"];
  if (outcome === "failure") return { outcome, detail: end.detail || "the job failed" };
  if (end.jobStatus !== "success") {
    return {
      outcome: "failure",
      detail: `the job ended ${end.jobStatus} after the agent ran (${end.outcome}: ${end.detail})`,
    };
  }
  return { outcome, detail: end.detail };
}

export type Kept =
  | { ok: true; summary: RunSummary; transcript: Redaction }
  | { ok: false; errors: string[] };

export function keepRun(agentJson: string, transcript: string, end: JobEnd, now: Date): Kept {
  let raw: unknown;
  try {
    raw = JSON.parse(agentJson);
  } catch {
    return { ok: false, errors: ["the agent run record is not valid JSON"] };
  }
  const parsed = agentRunSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: zodErrors(parsed.error) };
  const agent = parsed.data;
  const { outcome, detail } = finish(agent, end);
  const started = Date.parse(agent.started_at);
  const summary: RunSummary = {
    schema_version: 1,
    task: agent.task,
    runner: "cloud",
    repo: end.repo,
    target: end.target,
    model: agent.model,
    started_at: agent.started_at,
    duration_ms: agent.duration_ms ?? Math.max(0, now.getTime() - started),
    outcome,
    detail: redactSecrets(detail).text.slice(0, 300),
    posted: end.posted && outcome !== "failure",
    ...usageFromSession(transcript),
  };
  const errors = [...checkRunSummary(summary), ...leakErrors(summary)];
  if (errors.length) return { ok: false, errors: errors.map((e) => `run summary: ${e}`) };
  const redaction = redactSecrets(trimTranscript(transcript));
  if (redaction.unredactable.length) {
    return {
      ok: false,
      errors: redaction.unredactable.map((what) => `the transcript holds ${what}`),
    };
  }
  return { ok: true, summary, transcript: redaction };
}
