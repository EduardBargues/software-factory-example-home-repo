import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { firstLineOf } from "./errors.ts";
import { zodErrors } from "./report-core.ts";
import { cleanTranscript } from "./transcript.ts";

export const TASKS = ["explore", "implement", "review", "retro"] as const;

export const TARGET_KIND = {
  explore: "issue",
  implement: "issue",
  review: "pr",
  retro: "pr",
} as const satisfies Record<(typeof TASKS)[number], "issue" | "pr">;

const OUTCOMES = {
  explore: ["verdict"],
  implement: ["committed", "pr-opened"],
  review: ["review-ready", "review-blocked"],
  retro: ["report"],
} as const;

const count = z.int().min(0);

export const runSummarySchema = z
  .strictObject({
    schema_version: z.literal(1),
    task: z.enum(TASKS),
    runner: z.enum(["local", "cloud"]),
    repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/, "must be owner/name"),
    target: z.strictObject({ kind: z.enum(["issue", "pr"]), number: z.int().min(1) }),
    model: z.string().min(1),
    started_at: z.iso.datetime(),
    duration_ms: count,
    outcome: z.enum([
      "verdict",
      "committed",
      "pr-opened",
      "review-ready",
      "review-blocked",
      "report",
      "failure",
    ]),
    detail: z.string().max(300),
    posted: z.boolean(),
    tokens: z
      .strictObject({ input: count, output: count, cache_read: count, cache_creation: count })
      .optional(),
    cost_usd: z.number().min(0).optional(),
  })
  .superRefine((s, ctx) => {
    const allowed: readonly string[] = OUTCOMES[s.task];
    if (s.outcome !== "failure" && !allowed.includes(s.outcome)) {
      ctx.addIssue({
        code: "custom",
        path: ["outcome"],
        message: `a ${s.task} run ends in ${[...allowed, "failure"].join(", ")}`,
      });
    }
    if (s.target.kind !== TARGET_KIND[s.task]) {
      ctx.addIssue({
        code: "custom",
        path: ["target", "kind"],
        message: `wrong kind for ${s.task}`,
      });
    }
  });

export type RunSummary = z.infer<typeof runSummarySchema>;
export type Tokens = NonNullable<RunSummary["tokens"]>;

export function checkRunSummary(v: unknown): string[] {
  const r = runSummarySchema.safeParse(v);
  return r.success ? [] : zodErrors(r.error);
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

export function usageFromSession(jsonl: string): { tokens?: Tokens; cost_usd?: number } {
  const byMessage = new Map<string, Record<string, unknown>>();
  let cost: number | undefined;
  let total: number | undefined;
  let final: Record<string, unknown> | undefined;
  for (const line of jsonl.split("\n")) {
    let entry: unknown;
    try {
      entry = JSON.parse(line);
    } catch {
      continue;
    }
    if (!isObj(entry)) continue;
    if (typeof entry.costUSD === "number") cost = (cost ?? 0) + entry.costUSD;
    if (entry.type === "result" && typeof entry.total_cost_usd === "number") {
      total = entry.total_cost_usd;
    }
    if (entry.type === "result" && isObj(entry.usage)) final = entry.usage;
    const m = entry.message;
    if (entry.type === "assistant" && isObj(m) && isObj(m.usage) && typeof m.id === "string") {
      byMessage.set(m.id, m.usage);
    }
  }
  const n = (u: Record<string, unknown>, k: string): number =>
    typeof u[k] === "number" ? (u[k] as number) : 0;
  const out: { tokens?: Tokens; cost_usd?: number } = {};
  if (final || byMessage.size) {
    const all = final ? [final] : [...byMessage.values()];
    const sum = (k: string) => all.reduce((acc, u) => acc + n(u, k), 0);
    out.tokens = {
      input: sum("input_tokens"),
      output: sum("output_tokens"),
      cache_read: sum("cache_read_input_tokens"),
      cache_creation: sum("cache_creation_input_tokens"),
    };
  }
  const usd = total ?? cost;
  if (usd !== undefined) out.cost_usd = usd;
  return out;
}

export function repoOf(url: string): string {
  const m = /^https:\/\/github\.com\/([^/]+\/[^/]+)\//.exec(url);
  if (!m?.[1]) throw new Error(`not a GitHub issue or PR URL: ${url}`);
  return m[1];
}

type Start = Pick<RunSummary, "task" | "repo" | "target" | "model"> & {
  posted: boolean;
  dir: string;
};

export type RunRecorder = {
  end(outcome: RunSummary["outcome"], detail: string): void;
  fail(detail: string): void;
  session(result: { iterations?: readonly { sessionFilePath?: string }[] }): void;
  write(exitCode: number): string | null;
};

export const transcriptOf = (summaryFile: string): string =>
  summaryFile.replace(/\.json$/, ".jsonl");

function writeTranscript(file: string, session: string): string | null {
  const { text, unredactable } = cleanTranscript(session);
  if (unredactable.length) return `it holds ${unredactable.join(", ")}`;
  writeFileSync(file, text, "utf8");
  return null;
}

export function recordRun(start: Start, now: () => Date = () => new Date()): RunRecorder {
  const began = now();
  let ended: { outcome: RunSummary["outcome"]; detail: string } | null = null;
  let session: string | null = null;
  let noSession = "the run captured no session";
  let written: string | null = null;
  const rec: RunRecorder = {
    end(outcome, detail) {
      ended = { outcome, detail };
    },
    fail(detail) {
      ended = { outcome: "failure", detail };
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
      const finish: { outcome: RunSummary["outcome"]; detail: string } =
        ended && (exitCode === 0 || ended.outcome === "failure")
          ? ended
          : { outcome: "failure", detail: `exited with code ${exitCode}` };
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
        posted: start.posted && finish.outcome !== "failure",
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

export type OnExit = (listener: (code: number) => void) => unknown;

export function recordRunOnExit(
  start: Start,
  now?: () => Date,
  onExit: OnExit = (listener) => process.on("exit", listener),
): RunRecorder {
  const rec = recordRun(start, now);
  onExit((code) => {
    const file = rec.write(code);
    if (file) console.error(`[${start.task}] run summary: ${file}`);
  });
  return rec;
}
