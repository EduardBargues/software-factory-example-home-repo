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
  task: z.literal("explore"),
  runner: z.literal("local"),
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "must be owner/name"),
  target: z.strictObject({ kind: z.literal("issue"), number: z.int().min(1) }),
  model: z.string().min(1),
  started_at: z.iso.datetime(),
  duration_ms: count,
  outcome: z.enum(["verdict", "failure"]),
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
  fail(detail: string, options: { posted: boolean }): void;
  session(file: string | null): void;
  write(exitCode: number): string | null;
};

function writeTranscript(file: string, session: string): string | null {
  const { text, unredactable } = cleanTranscript(session);
  if (unredactable.length) return `it holds ${unredactable.join(", ")}`;
  writeFileSync(file, text);
  return null;
}

export function recordRun(start: Start, now: () => Date): RunRecorder {
  const began = now();
  let ended: RunEnd | null = null;
  let session: string | null = null;
  let noSession = "the run captured no session";
  const rec: RunRecorder = {
    end(outcome, detail) {
      ended = { outcome, detail, posted: start.posted };
    },
    fail(detail, { posted }) {
      ended = { outcome: "failure", detail, posted };
    },
    session(file) {
      if (!file) return;
      try {
        session = readFileSync(file, "utf8");
      } catch (err) {
        noSession = `could not read the session (${firstLineOf(err)})`;
      }
    },
    write(exitCode) {
      const finish: RunEnd = ended ?? {
        outcome: "failure",
        detail: `exited with code ${exitCode}`,
        posted: false,
      };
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
      const stem = join(start.dir, `run-${start.task}-${start.target.number}-${stamp}`);
      const written = `${stem}.json`;
      writeFileSync(written, `${JSON.stringify(summary, null, 2)}\n`);
      const skipped = session === null ? noSession : writeTranscript(`${stem}.jsonl`, session);
      if (skipped) console.error(`[${start.task}] transcript not kept: ${skipped}`);
      return written;
    },
  };
  return rec;
}
