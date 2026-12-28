import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { keepRun } from "../../interface.ts";
import type { CloudRunEnd, RunRetention, RunRetentionRefusal } from "../../interface.ts";

export const NOT_BUILT = { expectFailure: /not implemented/ };

export const GITHUB_TOKEN = `ghp_${"F".repeat(36)}`;

export const keyMarker = (edge: "BEGIN" | "END"): string =>
  `-----${edge} RSA PRIVATE ${"KEY"}-----`;

export const toolResult = (content: string): string =>
  JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", content }] } });

const EXPLORE = {
  task: "explore",
  model: "claude-haiku-4-5-20251001",
  started_at: "2026-12-23T00:00:00.000Z",
  duration_ms: 42_000,
  exit_code: 0,
};

const END: CloudRunEnd = {
  repo: "acme/shop",
  target: { kind: "issue", number: 30 },
  workflowRun: { id: 9001, attempt: 2 },
  jobStatus: "success",
  reportedOutcome: "verdict",
  outcomeDetail: "easy-call",
  postedToGithub: true,
};

function newFolder(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "run-retention-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

export function finishedExploreRun(t: TestContext) {
  const recordedRunFolder = newFolder(t);
  const artifactFolder = newFolder(t);
  const agentFile = join(recordedRunFolder, "agent.json");
  const transcriptFile = join(recordedRunFolder, "transcript.jsonl");
  writeFileSync(agentFile, JSON.stringify(EXPLORE));
  writeFileSync(transcriptFile, toolResult("a file"));
  return {
    recordedRunFolder,
    artifactFolder,
    recordAgent: (changes: Record<string, unknown>) =>
      writeFileSync(agentFile, JSON.stringify({ ...EXPLORE, ...changes })),
    recordAgentAs: (text: string) => writeFileSync(agentFile, text),
    recordTranscript: (...lines: string[]) => writeFileSync(transcriptFile, lines.join("\n")),
    keep: (changes: { [Field in keyof CloudRunEnd]?: unknown } = {}): RunRetention =>
      keepRun({ ...END, ...changes } as CloudRunEnd, {
        recordedRunFolder,
        artifactFolder,
        now: () => new Date("2026-12-23T00:05:00Z"),
      }),
    keptSummary: () => JSON.parse(readFileSync(join(artifactFolder, "run-summary.json"), "utf8")),
    keptTranscript: () => readFileSync(join(artifactFolder, "transcript.jsonl"), "utf8"),
  };
}

export type RecordedRun = ReturnType<typeof finishedExploreRun>;

export function assertRefused(
  run: RecordedRun,
  retention: RunRetention,
  reason: RunRetentionRefusal["reason"],
  ...problems: string[]
): void {
  assert.ok(retention.result === "refused", JSON.stringify(retention));
  assert.equal(retention.refusal.reason, reason);
  assert.equal(retention.refusal.problems.length, problems.length);
  for (const [at, problem] of problems.entries()) {
    assert.ok(retention.refusal.problems[at]?.includes(problem), JSON.stringify(retention));
  }
  assert.deepEqual(readdirSync(run.artifactFolder), []);
}
