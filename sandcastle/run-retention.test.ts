import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { RETENTION_DAYS, keepRun } from "./run-retention.ts";
import type { JobEnd } from "./run-retention.ts";
import { checkRunSummary } from "./run-summary.ts";
import { redactSecrets, trimTranscript } from "./transcript.ts";

const HERE = dirname(fileURLToPath(import.meta.url));

const FAKE = {
  anthropic: "sk-ant-oat01-FAKEFAKEFAKEFAKE_fake-0000",
  github: `ghp_${"F".repeat(36)}`,
  slack: "xoxb-0000000000-FAKEfakeFAKE",
};

const agent = (over: Record<string, unknown> = {}) =>
  JSON.stringify({
    task: "explore",
    model: "claude-haiku-4-5-20251001",
    started_at: "2026-12-23T00:00:00.000Z",
    duration_ms: 42_000,
    exit_code: 0,
    ...over,
  });

const end = (over: Partial<JobEnd> = {}): JobEnd => ({
  repo: "acme/child-repo",
  target: { kind: "issue", number: 30 },
  outcome: "verdict",
  detail: "easy-call",
  posted: true,
  jobStatus: "success",
  ...over,
});

const transcript = [
  JSON.stringify({
    type: "assistant",
    message: { id: "m1", usage: { input_tokens: 3, output_tokens: 4 } },
  }),
  JSON.stringify({
    type: "user",
    message: {
      content: [
        {
          type: "tool_result",
          content: `token=${FAKE.anthropic}\nghp ${FAKE.github} ${FAKE.slack}`,
        },
      ],
    },
  }),
  JSON.stringify({
    type: "result",
    total_cost_usd: 0.01,
    usage: { input_tokens: 3, output_tokens: 40, cache_read_input_tokens: 5 },
  }),
].join("\n");

const NOW = new Date("2026-12-23T00:05:00Z");

const pem = (edge: "BEGIN" | "END", kind = "") =>
  `-----${edge} ${kind}${kind ? " " : ""}PRIVATE ${"KEY"}-----`;

test("known token shapes are redacted, even right after an escaped newline", () => {
  const r = redactSecrets(transcript);
  for (const secret of Object.values(FAKE)) assert.ok(!r.text.includes(secret), secret);
  assert.deepEqual(r.redacted, { anthropic: 1, github: 1, slack: 1 });
  assert.deepEqual(r.unredactable, []);
  for (const line of r.text.split("\n")) JSON.parse(line);
});

test("a whole private key is redacted; one with no end marker is unredactable", () => {
  const key = `${pem("BEGIN", "RSA")}\\nMIIfake\\n${pem("END", "RSA")}`;
  assert.equal(redactSecrets(`a ${key} b`).text, "a <redacted:private-key> b");
  assert.deepEqual(redactSecrets(`${pem("BEGIN", "OPENSSH")}\\nMIIfa`).unredactable, [
    "a private key with no end marker",
  ]);
});

test("a finished run keeps a valid cloud summary with the result event's usage", () => {
  const kept = keepRun(agent(), transcript, end(), NOW);
  assert.ok(kept.ok);
  assert.deepEqual(checkRunSummary(kept.summary), []);
  assert.equal(kept.summary.runner, "cloud");
  assert.equal(kept.summary.duration_ms, 42_000);
  assert.deepEqual(kept.summary.tokens, { input: 3, output: 40, cache_read: 5, cache_creation: 0 });
  assert.equal(kept.summary.cost_usd, 0.01);
  assert.ok(!kept.transcript.text.includes(FAKE.github));
});

test("an agent or job that did not succeed is a failure, and says whether it posted", () => {
  const unposted = end({ posted: false });
  const cases: [string, JobEnd, string][] = [
    [agent({ exit_code: 1 }), unposted, "the agent exited with code 1"],
    [
      agent({ exit_code: undefined, duration_ms: undefined }),
      unposted,
      "the agent did not finish (timed out or cancelled)",
    ],
    [agent(), end({ outcome: "" }), "the job reported no outcome"],
    [
      agent(),
      end({ outcome: "failure", detail: "no valid explore report", posted: false }),
      "no valid explore report",
    ],
    [
      agent(),
      end({ jobStatus: "failure" }),
      "the job ended failure after the agent ran (verdict: easy-call)",
    ],
  ];
  for (const [a, e, detail] of cases) {
    const kept = keepRun(a, transcript, e, NOW);
    assert.ok(kept.ok, detail);
    assert.equal(kept.summary.outcome, "failure");
    assert.equal(kept.summary.detail, detail);
    assert.equal(kept.summary.posted, e.posted);
  }
  const partly = "filing stopped part-way";
  const stopped = end({ outcome: "failure", detail: partly, posted: true, jobStatus: "failure" });
  const kept = keepRun(agent(), transcript, stopped, NOW);
  assert.ok(kept.ok);
  assert.equal(kept.summary.detail, partly);
  assert.equal(kept.summary.posted, true);
  const timedOut = keepRun(agent({ exit_code: undefined, duration_ms: undefined }), "", end(), NOW);
  assert.ok(timedOut.ok);
  assert.equal(timedOut.summary.duration_ms, 300_000);
});

test("nothing is kept when the summary is invalid or the transcript holds an unredactable secret", () => {
  const bad = keepRun(agent(), transcript, end({ outcome: "pr-opened" }), NOW);
  assert.ok(!bad.ok);
  assert.ok(
    bad.errors.some((e) => e.startsWith("run summary: outcome:")),
    JSON.stringify(bad.errors),
  );
  const leaky = keepRun(agent(), transcript, end({ detail: "<b>x</b>" }), NOW);
  assert.ok(!leaky.ok);
  const key = keepRun(agent(), `${pem("BEGIN")}\\nMIIfa`, end(), NOW);
  assert.deepEqual(key.ok ? [] : key.errors, [
    "the transcript holds a private key with no end marker",
  ]);
  assert.ok(!keepRun("{", transcript, end(), NOW).ok);
});

test("the CLI writes the redacted artifact files and names the artifact", () => {
  const run = mkdtempSync(join(tmpdir(), "run-retention-"));
  const out = mkdtempSync(join(tmpdir(), "run-retention-out-"));
  writeFileSync(join(run, "agent.json"), agent());
  writeFileSync(join(run, "transcript.jsonl"), transcript);
  const cli = join(HERE, "run-retention-cli.ts");
  const name = execFileSync(process.execPath, [cli, "keep", run, out], {
    env: {
      ...process.env,
      REPO: "acme/child-repo",
      TARGET_KIND: "issue",
      TARGET_NUMBER: "30",
      OUTCOME: "verdict",
      DETAIL: "easy-call",
      POSTED: "true",
      JOB_STATUS: "success",
    },
    stdio: ["ignore", "pipe", "pipe"],
  }).toString();
  assert.equal(name, "run-explore-30\n");
  assert.deepEqual(
    checkRunSummary(JSON.parse(readFileSync(join(out, "run-summary.json"), "utf8"))),
    [],
  );
  assert.ok(!readFileSync(join(out, "transcript.jsonl"), "utf8").includes(FAKE.anthropic));
  assert.equal(
    execFileSync(process.execPath, [cli, "retention"]).toString(),
    `${RETENTION_DAYS}\n`,
  );
});

test("the kept transcript drops the duplicate tool result copy and opaque thinking signatures", () => {
  const user = {
    type: "user",
    message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "file body" }] },
    tool_use_result: { file: { filePath: "/home/runner/x.py", content: "file body" } },
  };
  const assistant = {
    type: "assistant",
    message: {
      id: "m1",
      content: [
        { type: "thinking", thinking: "", signature: "EqQBCkYIBxgCKkB" },
        { type: "tool_use", id: "t1", name: "Read", input: { file_path: "x.py" } },
      ],
    },
  };
  const out = trimTranscript(
    [JSON.stringify(user), JSON.stringify(assistant), "not json"].join("\n"),
  );
  const [u, a, raw] = out.split("\n");
  assert.deepEqual(JSON.parse(u ?? ""), { type: "user", message: user.message });
  assert.deepEqual(JSON.parse(a ?? "").message.content, [
    { type: "thinking", thinking: "" },
    assistant.message.content[1],
  ]);
  assert.equal(raw, "not json");
  const kept = keepRun(agent(), JSON.stringify(user), end(), NOW);
  assert.ok(kept.ok);
  assert.ok(!kept.transcript.text.includes("tool_use_result"));
});

test("the cloud's step for an invalid retro report says why, as plain text for the kept summary", () => {
  const dir = mkdtempSync(join(tmpdir(), "retro-report-"));
  const [report, origin] = [join(dir, "report.json"), join(dir, "origin.json")];
  writeFileSync(report, "<p>\nnot json");
  writeFileSync(origin, JSON.stringify({ repo: "acme/shop" }));
  const cli = join(HERE, "retro-report-cli.ts");
  const step = spawnSync(process.execPath, [cli, "post", report, origin], { encoding: "utf8" });
  assert.equal(step.status, 1);
  const [outcome, detail = "", posted] = step.stdout.split("\n");
  assert.equal(outcome, "outcome=failure");
  assert.match(detail, /^detail=invalid report: the agent output is not valid JSON \([^<>]*\)$/);
  assert.equal(posted, "posted=false");
});

test("the cloud's retro step refuses a call it does not know, with its usage", () => {
  const cli = join(HERE, "retro-report-cli.ts");
  const step = spawnSync(process.execPath, [cli, "post"], { encoding: "utf8" });
  assert.equal(step.status, 2);
  assert.equal(step.stdout, "");
  assert.match(step.stderr, /^usage: retro-report-cli\.ts /);
});
