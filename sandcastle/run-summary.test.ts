import { mock, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkRunSummary, recordRun, repoOf, usageFromSession } from "./run-summary.ts";
import type { RunSummary } from "./run-summary.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

const complete = (): RunSummary => ({
  schema_version: 1,
  task: "explore",
  runner: "local",
  repo: "acme/child-repo",
  target: { kind: "issue", number: 30 },
  model: "claude-haiku-4-5-20251001",
  started_at: "2026-12-23T00:00:00.000Z",
  duration_ms: 61_000,
  outcome: "verdict",
  detail: "easy-call",
  posted: false,
  tokens: { input: 120, output: 900, cache_read: 40_000, cache_creation: 8_000 },
  cost_usd: 0.04,
});

test("a complete summary validates", () => {
  assert.deepEqual(checkRunSummary(complete()), []);
});

test("a summary without token or cost figures validates", () => {
  const s: Partial<RunSummary> = complete();
  delete s.tokens;
  delete s.cost_usd;
  assert.deepEqual(checkRunSummary(s), []);
});

test("an invalid summary fails, naming each problem", () => {
  const errs = checkRunSummary({
    ...complete(),
    repo: "child-repo",
    outcome: "pr-opened",
    duration_ms: -1,
    extra: true,
  });
  assert.ok(
    errs.some((e) => e.startsWith("repo:")),
    JSON.stringify(errs),
  );
  assert.ok(
    errs.some((e) => e.startsWith("duration_ms:")),
    JSON.stringify(errs),
  );
  assert.ok(
    errs.some((e) => e.includes("extra")),
    JSON.stringify(errs),
  );
  assert.deepEqual(checkRunSummary({ ...complete(), outcome: "pr-opened" }), [
    "outcome: a explore run ends in verdict, failure",
  ]);
  assert.deepEqual(checkRunSummary({ ...complete(), task: "review", outcome: "review-ready" }), [
    "target.kind: wrong kind for review",
  ]);
});

test("token figures are summed once per model message from the session transcript", () => {
  const line = (id: string, input: number, output: number) =>
    JSON.stringify({
      type: "assistant",
      message: {
        id,
        usage: { input_tokens: input, output_tokens: output, cache_read_input_tokens: 10 },
      },
    });
  const jsonl = [
    line("a", 5, 1),
    line("a", 5, 7),
    line("b", 3, 2),
    "not json",
    '{"type":"user"}',
  ].join("\n");
  assert.deepEqual(usageFromSession(jsonl), {
    tokens: { input: 8, output: 9, cache_read: 20, cache_creation: 0 },
  });
  assert.deepEqual(usageFromSession('{"type":"user"}'), {});
});

test("the repo comes from the issue or PR URL", () => {
  assert.equal(repoOf("https://github.com/acme/child-repo/issues/30"), "acme/child-repo");
  assert.equal(repoOf("https://github.com/acme/child-repo/pull/7"), "acme/child-repo");
  assert.throws(() => repoOf("acme/child-repo#7"));
});

test("a recorded run writes a valid summary; one that never ended is a failure", () => {
  const dir = mkdtempSync(join(tmpdir(), "run-summary-"));
  const times = [new Date("2026-12-23T00:00:00Z"), new Date("2026-12-23T00:01:00Z")];
  const start = {
    task: "implement" as const,
    repo: "acme/child-repo",
    target: { kind: "issue" as const, number: 24 },
    model: "m",
    posted: true,
    dir,
  };
  const ok = recordRun(start, () => times.shift() ?? new Date());
  ok.end("pr-opened", "https://github.com/acme/child-repo/pull/9");
  const okFile = ok.write(0);
  const s = JSON.parse(readFileSync(okFile ?? "", "utf8"));
  assert.deepEqual(checkRunSummary(s), []);
  assert.equal(s.duration_ms, 60_000);
  assert.equal(s.outcome, "pr-opened");
  assert.equal(s.posted, true);

  const failed = recordRun({ ...start, dir: mkdtempSync(join(tmpdir(), "run-summary-")) });
  failed.end("committed", "branch");
  const f = JSON.parse(readFileSync(failed.write(1) ?? "", "utf8"));
  assert.deepEqual(checkRunSummary(f), []);
  assert.equal(f.outcome, "failure");
  assert.equal(f.detail, "exited with code 1");
  assert.equal(f.posted, false);
});

test("a run that dies mid-way still writes a failure summary on exit", () => {
  const dir = mkdtempSync(join(tmpdir(), "run-summary-"));
  const script = join(dir, "dies.ts");
  writeFileSync(
    script,
    `import { recordRunOnExit } from ${JSON.stringify(join(HERE, "run-summary.ts"))};
recordRunOnExit({ task: "review", repo: "acme/child-repo", target: { kind: "pr", number: 7 }, model: "m", posted: false, dir: ${JSON.stringify(dir)} });
throw new Error("boom");
`,
  );
  assert.throws(() => execFileSync(process.execPath, [script], { stdio: "pipe" }));
  const files = readdirSync(dir).filter((f) => f.startsWith("run-review-7-"));
  assert.equal(files.length, 1);
  const s = JSON.parse(readFileSync(join(dir, files[0] ?? ""), "utf8"));
  assert.deepEqual(checkRunSummary(s), []);
  assert.equal(s.outcome, "failure");
});

test("a run that records why it failed keeps that reason", () => {
  const r = recordRun({
    task: "explore",
    repo: "acme/child-repo",
    target: { kind: "issue", number: 24 },
    model: "m",
    posted: true,
    dir: mkdtempSync(join(tmpdir(), "run-summary-")),
  });
  r.fail("invalid report: risks[2]: contains a local/absolute path");
  const s = JSON.parse(readFileSync(r.write(1) ?? "", "utf8"));
  assert.equal(s.outcome, "failure");
  assert.equal(s.detail, "invalid report: risks[2]: contains a local/absolute path");
  assert.equal(s.posted, false);
});

test("a run that failed after it posted says so", () => {
  const r = recordRun({
    task: "retro",
    repo: "acme/child-repo",
    target: { kind: "pr", number: 9 },
    model: "m",
    posted: true,
    dir: mkdtempSync(join(tmpdir(), "run-summary-")),
  });
  r.fail("filing stopped part-way", { posted: true });
  const s = JSON.parse(readFileSync(r.write(1) ?? "", "utf8"));
  assert.equal(s.outcome, "failure");
  assert.equal(s.posted, true);
});

function runWithSession(session: string): { files: string[]; dir: string; said: string[] } {
  const dir = mkdtempSync(join(tmpdir(), "run-summary-"));
  const sessionFilePath = join(mkdtempSync(join(tmpdir(), "session-")), "s.jsonl");
  writeFileSync(sessionFilePath, session);
  const said: string[] = [];
  const log = mock.method(console, "error", (line: string) => said.push(line));
  const r = recordRun({
    task: "explore",
    repo: "acme/child-repo",
    target: { kind: "issue", number: 30 },
    model: "m",
    posted: false,
    dir,
  });
  r.session({ iterations: [{ sessionFilePath }] });
  r.end("verdict", "easy-call");
  r.write(0);
  log.mock.restore();
  return { files: readdirSync(dir).sort(), dir, said };
}

test("a local run keeps its trimmed, redacted transcript beside its summary", () => {
  const github = `ghp_${"F".repeat(36)}`;
  const secrets = `sk-ant-oat01-FAKEFAKE xoxb-0000000000-FAKEfakeFAKE ${github}`;
  const message = {
    content: [
      { type: "tool_result", content: secrets },
      { type: "thinking", thinking: "", signature: "EqQBCkYIBxgCKkB" },
    ],
  };
  const { files, dir, said } = runWithSession(
    JSON.stringify({ type: "user", message, toolUseResult: { stdout: secrets } }),
  );
  const [summary = "", transcript = ""] = files;
  assert.equal(files.length, 2);
  assert.equal(transcript, summary.replace(/\.json$/, ".jsonl"));
  assert.deepEqual(JSON.parse(readFileSync(join(dir, transcript), "utf8")), {
    type: "user",
    message: {
      content: [
        {
          type: "tool_result",
          content: "<redacted:anthropic> <redacted:slack> <redacted:github>",
        },
        { type: "thinking", thinking: "" },
      ],
    },
  });
  assert.deepEqual(said, []);
});

test("a transcript with an unredactable secret is not written, and the run says so", () => {
  const { files, said } = runWithSession(`-----BEGIN ${"PRIVATE"} KEY-----\\nMIIfa`);
  assert.equal(files.length, 1);
  assert.match(files[0] ?? "", /\.json$/);
  assert.deepEqual(said, [
    "[explore] transcript not kept: it holds a private key with no end marker",
  ]);
});

test("a retro run targets a PR and ends in a report", () => {
  const retro = {
    ...complete(),
    task: "retro",
    target: { kind: "pr", number: 144 },
    outcome: "report",
    detail: "2 proposals",
  };
  assert.deepEqual(checkRunSummary(retro), []);
  assert.deepEqual(checkRunSummary({ ...retro, target: { kind: "issue", number: 141 } }), [
    "target.kind: wrong kind for retro",
  ]);
  assert.deepEqual(checkRunSummary({ ...retro, outcome: "verdict" }), [
    "outcome: a retro run ends in report, failure",
  ]);
});

test("a run whose session can't be read is recorded without its transcript, and says so", () => {
  const dir = mkdtempSync(join(tmpdir(), "run-summary-"));
  const said: string[] = [];
  const log = mock.method(console, "error", (line: string) => said.push(line));
  const r = recordRun({
    task: "retro",
    repo: "acme/child-repo",
    target: { kind: "pr", number: 9 },
    model: "m",
    posted: false,
    dir,
  });
  r.session({ iterations: [{ sessionFilePath: join(dir, "gone.jsonl") }] });
  r.end("report", "0 proposals");
  r.write(0);
  log.mock.restore();
  assert.equal(readdirSync(dir).length, 1);
  assert.match(
    said[0] ?? "",
    /^\[retro\] transcript not kept: could not read the session \(ENOENT/,
  );
});

test("an invalid run summary is not written, and the run says so", () => {
  const dir = mkdtempSync(join(tmpdir(), "run-summary-"));
  const said: string[] = [];
  const log = mock.method(console, "error", (line: string) => said.push(line));
  const r = recordRun({
    task: "retro",
    repo: "acme/child-repo",
    target: { kind: "pr", number: 9 },
    model: "m",
    posted: false,
    dir,
  });
  r.end("verdict", "easy-call");
  const file = r.write(0);
  log.mock.restore();
  assert.equal(file, null);
  assert.deepEqual(readdirSync(dir), []);
  assert.match(said[0] ?? "", /^\[retro\] run summary is INVALID, not written:/);
});
