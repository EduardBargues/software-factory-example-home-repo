import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { firstLineOf } from "./errors.ts";
import { zodErrors } from "./report-core.ts";
import { cleanTranscript } from "./transcript.ts";
import { usageFromSession } from "./usage.ts";

const count = z.int().min(0);

const runSummarySchema = z.strictObject({
  schema_version: z.literal(1),
  task: z.literal("review"),
  runner: z.enum(["local", "cloud"]),
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "must be owner/name"),
  target: z.strictObject({ kind: z.literal("pr"), number: z.int().min(1) }),
  model: z.string().min(1),
  started_at: z.iso.datetime(),
  duration_ms: count,
  outcome: z.enum(["review-ready", "review-blocked", "failure"]),
  detail: z.string().max(300),
  posted: z.boolean(),
  tokens: z
    .strictObject({ input: count, output: count, cache_read: count, cache_creation: count })
    .optional(),
  cost_usd: z.number().min(0).optional(),
});

type RunSummary = z.infer<typeof runSummarySchema>;
export type Tokens = NonNullable<RunSummary["tokens"]>;

function checkRunSummary(v: unknown): string[] {
  const r = runSummarySchema.safeParse(v);
  return r.success ? [] : zodErrors(r.error);
}

type Start = Pick<RunSummary, "task" | "repo" | "target" | "model"> & {
  posted: boolean;
  dir: string;
};

type RunEnd = Pick<RunSummary, "outcome" | "detail" | "posted">;

export type RunRecorder = {
  end(outcome: RunSummary["outcome"], detail: string): void;
  fail(detail: string, options?: { posted: boolean }): void;
  session(result: { iterations?: readonly { sessionFilePath?: string }[] }): void;
  write(exitCode: number): string | null;
};

const transcriptOf = (summaryFile: string): string => summaryFile.replace(/\.json$/, ".jsonl");

function writeTranscript(file: string, session: string): string | null {
  const { text, unredactable } = cleanTranscript(session);
  if (unredactable.length) return `it holds ${unredactable.join(", ")}`;
  writeFileSync(file, text, "utf8");
  return null;
}

export function recordRun(start: Start, now: () => Date = () => new Date()): RunRecorder {
  const began = now();
  let ended: RunEnd | null = null;
  let session: string | null = null;
  let noSession = "the run captured no session";
  let written: string | null = null;
  const rec: RunRecorder = {
    end(outcome, detail) {
      ended = { outcome, detail, posted: start.posted };
    },
    fail(detail, { posted } = { posted: false }) {
      ended = { outcome: "failure", detail, posted };
    },
    session(result) {
      const file = result.iterations?.at(-1)?.sessionFilePath;
      if (!file) return;
      try {
        session = readFileSync(file, "utf8");
      } catch (err) {
        noSession = `could not read the session (${firstLineOf(err)})`;
      }
    },
    write(exitCode) {
      if (written) return written;
      const finish: RunEnd =
        ended && (exitCode === 0 || ended.outcome === "failure")
          ? ended
          : { outcome: "failure", detail: `exited with code ${exitCode}`, posted: false };
      const summary: RunSummary = {
        schema_version: 1,
        task: start.task,
        runner: "local",
        repo: start.repo,
        target: start.target,
        model: start.model,
        started_at: began.toISOString(),
        duration_ms: Math.max(0, now().getTime() - began.getTime()),
        outcome: finish.outcome,
        detail: finish.detail.slice(0, 300),
        posted: finish.posted,
        ...(session === null ? {} : usageFromSession(session)),
      };
      const errors = checkRunSummary(summary);
      if (errors.length) {
        console.error(
          `[${start.task}] run summary is INVALID, not written:\n  ${errors.join("\n  ")}`,
        );
        return null;
      }
      mkdirSync(start.dir, { recursive: true });
      const stamp = summary.started_at.replace(/[:.]/g, "-");
      written = join(start.dir, `run-${start.task}-${start.target.number}-${stamp}.json`);
      writeFileSync(written, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
      const skipped =
        session === null ? noSession : writeTranscript(transcriptOf(written), session);
      if (skipped) console.error(`[${start.task}] transcript not kept: ${skipped}`);
      return written;
    },
  };
  return rec;
}
