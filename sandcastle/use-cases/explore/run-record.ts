import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { messageOf } from "./errors.ts";
import type { Verdict } from "./report.ts";
import { cleanTranscript, usageIn } from "./transcript.ts";

type Run = { repo: string; ticket: number; model: string; willPost: boolean; folder: string };

type RunEnd = { outcome: "verdict" | "failure"; detail: string; posted: boolean };

export type RunRecord = {
  end: (verdict: Verdict) => void;
  fail: (reason: string, options: { posted: boolean }) => void;
  readSession: (file: string | null) => void;
  write: (exitCode: number) => string | null;
};

const count = z.int().min(0);

const recorded = z.object({
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "must be owner/name"),
  tokens: z
    .object({ input: count, output: count, cache_read: count, cache_creation: count })
    .optional(),
  cost_usd: z.number().min(0).optional(),
});

function writeTranscript(file: string, session: string): string | null {
  const { text, leftovers } = cleanTranscript(session);
  if (leftovers.length) return `it holds ${leftovers.join(", ")}`;
  writeFileSync(file, text);
  return null;
}

export function recordRun({ repo, ticket, model, willPost, folder }: Run): RunRecord {
  const startedAt = new Date();
  let ended: RunEnd | undefined;
  let session: string | null = null;
  let noSession = "the run captured no session";
  return {
    end(verdict) {
      ended = { outcome: "verdict", detail: verdict, posted: willPost };
    },
    fail(reason, { posted }) {
      ended = { outcome: "failure", detail: reason, posted };
    },
    readSession(file) {
      if (!file) return;
      try {
        session = readFileSync(file, "utf8");
      } catch (error) {
        noSession = `could not read the session (${messageOf(error)})`;
      }
    },
    write(exitCode) {
      const { outcome, detail, posted } = ended ?? {
        outcome: "failure",
        detail: `exited with code ${exitCode}`,
        posted: false,
      };
      const summary = {
        schema_version: 1,
        task: "explore",
        runner: "local",
        repo,
        target: { kind: "issue", number: ticket },
        model,
        started_at: startedAt.toISOString(),
        duration_ms: Math.max(0, Date.now() - startedAt.getTime()),
        outcome,
        detail: detail.slice(0, 300),
        posted,
        ...(session === null ? {} : usageIn(session)),
      };
      const { error } = recorded.safeParse(summary);
      if (error) {
        const errors = error.issues.map(({ path, message }) => `${path.join(".")}: ${message}`);
        console.error(`[explore] run summary is INVALID, not written:\n  ${errors.join("\n  ")}`);
        return null;
      }
      mkdirSync(folder, { recursive: true });
      const startStamp = summary.started_at.replace(/[:.]/g, "-");
      const name = join(folder, `run-explore-${ticket}-${startStamp}`);
      writeFileSync(`${name}.json`, `${JSON.stringify(summary, null, 2)}\n`);
      const notKept = session === null ? noSession : writeTranscript(`${name}.jsonl`, session);
      if (notKept) console.error(`[explore] transcript not kept: ${notKept}`);
      return `${name}.json`;
    },
  };
}
