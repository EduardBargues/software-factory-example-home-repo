import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { retroJsonSchema } from "../../interface.ts";
import type { RetroProposal } from "../../interface.ts";
import {
  DRY_RUN,
  LINT,
  POST,
  SESSION,
  TOKEN_IN_SHELL,
  reporting,
  retro,
  retroTicketOf,
} from "./run-dsl.ts";

const RETRO_TICKET = {
  repo: "acme/shop",
  number: 100,
  url: "https://github.com/acme/shop/issues/100",
};
const SUB_ISSUE = {
  repo: "acme/shop",
  number: 101,
  url: "https://github.com/acme/shop/issues/101",
};

const RECORDED = {
  schema_version: 1,
  task: "retro",
  runner: "local",
  repo: "acme/shop",
  target: { kind: "pr", number: 9 },
  model: "claude-opus-5-6",
  tokens: { input: 5, output: 7, cache_read: 0, cache_creation: 0 },
};

const withoutTimes = (summary: Record<string, unknown> | undefined): object => {
  const { started_at: _start, duration_ms: _duration, ...rest } = summary ?? {};
  return rest;
};

const SPELLED_OUT = `**Impact: medium** — one redone turn · **Effort: S** — one line

- **Layer:** automated-check
- **Repo:** acme/shop
- **Problem:** Review fixed a bare except.
- **Evidence:**
  - review run 1: fixed a bare except
- **Change:** Enable ruff rule E722.
- **Paths:** \`pyproject.toml\``;

const SKIPPED: RetroProposal = { ...LINT, title: "Skip", worth_a_ticket: false };

test("a dry run prints the report, those worth building first, and files nothing", async (t) => {
  const { run, printed, github, summary, transcript } = await retro(t, {
    agentAnswers: (sessionFile) => ({
      output: reporting("Two catches.", SKIPPED, LINT),
      sessionFile,
    }),
  });
  assert.deepEqual(run, { kind: "printed" });
  assert.deepEqual(printed, [
    `
===== RETRO REPORT (PR #9) =====

Two catches.

## Worth building

### Lint bans bare except
${SPELLED_OUT}

## Not worth building

### Skip
${SPELLED_OUT}

## Missing runs
None.

==========================================
`,
  ]);
  assert.deepEqual(github.writes, []);
  assert.deepEqual(withoutTimes(summary), {
    ...RECORDED,
    outcome: "report",
    detail: "2 proposals",
    posted: false,
  });
  assert.deepEqual(transcript, SESSION);
});

test("a report with nothing worth building says so, and names the missing runs", async (t) => {
  const { printed } = await retro(t, {
    change: (cycle) => {
      cycle.keptRuns = cycle.keptRuns.slice(2);
    },
    agentAnswers: () => ({ output: reporting("One catch.", SKIPPED), sessionFile: null }),
  });
  const [report = ""] = printed;
  assert.ok(report.includes("## Worth building\nNone worth building.\n\n## Not worth"), report);
  const missing =
    "## Missing runs\n- explore: no run was kept\n- implement: no run was kept\n\n====";
  assert.ok(report.includes(missing), report);
});

test("a post prints the report and files it", async (t) => {
  const { run, printed, github, summary } = await retro(t, { request: POST });
  assert.deepEqual(run, {
    kind: "filed",
    ticket: RETRO_TICKET,
    subIssues: [SUB_ISSUE],
    recurred: [],
  });
  assert.equal(printed.length, 1);
  assert.ok(printed[0]?.includes(`One catch.\n\n## Worth building\n\n### ${LINT.title}\n`));
  assert.deepEqual(
    github.issues.map(({ title }) => title),
    ['Retro: #7 "Poll skips closed issues"', "Lint bans bare except"],
  );
  assert.deepEqual(withoutTimes(summary), {
    ...RECORDED,
    outcome: "report",
    detail: `filed ${RETRO_TICKET.url} with 1 sub-issues, 0 seen before`,
    posted: true,
  });
});

test("a dry run goes ahead when the PR already has an open retro ticket", async (t) => {
  const { run } = await retro(t, {
    change: (cycle) => {
      cycle.issues = [retroTicketOf(9)];
    },
  });
  assert.deepEqual(run, { kind: "printed" });
});

test("the agent runs on the staged cycle with retro's settings, the report schema and the hub clone to read", async (t) => {
  const { root, asked, staged } = await retro(t);
  const hub = join(root, "hub");
  assert.deepEqual(asked, [
    {
      model: "claude-opus-5-6",
      permissionMode: "plan",
      allowedTools: ["Read", "Grep", "Glob", "Skill"],
      deniedTools: ["Bash", "Edit", "Write", "WebFetch", "WebSearch", "NotebookEdit"],
      maxTurns: 80,
      credential: { kind: "subscription-token", token: "shell-token" },
      jsonSchema: retroJsonSchema,
      branch: "sandcastle-retro/pr-9",
      sandbox: { mounts: [{ hostPath: hub, sandboxPath: hub, readonly: true }] },
      skillsFolder: hub,
    },
  ]);
  assert.ok(staged?.["pr.md"]?.includes("# PR #9: Skip closed issues"));
});

test("a request without a repo is about the checkout's own", async (t) => {
  const { run, summary } = await retro(t, { request: { ...DRY_RUN, repo: null }, isClone: true });
  assert.deepEqual(run, { kind: "printed" });
  assert.equal(summary?.repo, "acme/shop");
});

test("a run is named after its own PR", async (t) => {
  const { asked, summary } = await retro(t, {
    request: { ...DRY_RUN, pr: 12 },
    change: (cycle) => {
      cycle.pull.number = 12;
    },
  });
  assert.equal(asked[0]?.branch, "sandcastle-retro/pr-12");
  assert.deepEqual(summary?.target, { kind: "pr", number: 12 });
});

test("a request without a repo is refused when the checkout has no GitHub origin", async (t) => {
  const { run, root, requests, summary } = await retro(t, {
    request: { ...DRY_RUN, repo: null },
  });
  const reason = `the origin of ${root} is not a GitHub repo: name the PR's repo with --repo owner/name`;
  assert.deepEqual(run, { kind: "refused", reason });
  assert.deepEqual([requests, summary], [0, undefined]);
});

test("settings in the file count", async (t) => {
  const settingsFile =
    "ANTHROPIC_API_KEY=file-key\nSANDCASTLE_RETRO_MODEL=opus\nSANDCASTLE_RETRO_MAX_TURNS=12\n";
  const { asked, summary } = await retro(t, { shell: {}, settingsFile });
  assert.partialDeepStrictEqual(asked[0], {
    credential: { kind: "api-key", key: "file-key" },
    model: "opus",
    maxTurns: 12,
  });
  assert.equal(summary?.model, "opus");
});

test("the shell's settings win over the file's", async (t) => {
  const { asked } = await retro(t, {
    shell: { ...TOKEN_IN_SHELL, SANDCASTLE_RETRO_MODEL: "sonnet" },
    settingsFile: "CLAUDE_CODE_OAUTH_TOKEN=file-token\nSANDCASTLE_RETRO_MODEL=opus\n",
  });
  assert.partialDeepStrictEqual(asked[0], {
    credential: { kind: "subscription-token", token: "shell-token" },
    model: "sonnet",
  });
});

test("empty settings leave the defaults", async (t) => {
  const { asked } = await retro(t, {
    shell: { ...TOKEN_IN_SHELL, ANTHROPIC_API_KEY: "", SANDCASTLE_RETRO_MODEL: " " },
    settingsFile: "SANDCASTLE_RETRO_MAX_TURNS=\n",
  });
  assert.partialDeepStrictEqual(asked[0], {
    credential: { kind: "subscription-token", token: "shell-token" },
    model: "claude-opus-5-6",
    maxTurns: 80,
  });
});

test("an empty setting in the shell leaves the file's", async (t) => {
  const { asked } = await retro(t, {
    shell: { CLAUDE_CODE_OAUTH_TOKEN: "", SANDCASTLE_RETRO_MODEL: "" },
    settingsFile: "CLAUDE_CODE_OAUTH_TOKEN=file-token\nSANDCASTLE_RETRO_MODEL=opus\n",
  });
  assert.partialDeepStrictEqual(asked[0], {
    credential: { kind: "subscription-token", token: "file-token" },
    model: "opus",
  });
});

test("a GitHub token in the settings file is the one GitHub gets", async (t) => {
  const { run } = await retro(t, { isGithubTokenInFile: true });
  assert.deepEqual(run, { kind: "printed" });
});

test("a settings file that can't be read is refused", async (t) => {
  const { run, requests } = await retro(t, { isSettingsFileUnreadable: true });
  assert.ok(run.kind === "refused", JSON.stringify(run));
  assert.match(run.reason, /should be a valid string|illegal operation on a directory/);
  assert.equal(requests, 0);
});

for (const limit of ["0", "-1", "2.5", "lots"]) {
  test(`a turn limit of ${limit} is refused before GitHub is contacted`, async (t) => {
    const { run, requests, asked, summary } = await retro(t, {
      shell: { ...TOKEN_IN_SHELL, SANDCASTLE_RETRO_MAX_TURNS: limit },
    });
    assert.ok(run.kind === "refused", JSON.stringify(run));
    const start = `invalid SANDCASTLE_RETRO_MAX_TURNS '${limit}': `;
    assert.ok(run.reason.startsWith(start), run.reason);
    assert.deepEqual([requests, asked, summary], [0, [], undefined]);
  });
}

test("two credentials are refused before GitHub is contacted, naming both", async (t) => {
  const { run, requests, asked } = await retro(t, {
    settingsFile: "ANTHROPIC_API_KEY=file-key\n",
  });
  assert.deepEqual(run, {
    kind: "refused",
    reason: "both CLAUDE_CODE_OAUTH_TOKEN and ANTHROPIC_API_KEY are set: keep only one",
  });
  assert.deepEqual([requests, asked], [0, []]);
});

test("no credential is refused before GitHub is contacted, saying how to get one", async (t) => {
  const { run, requests, asked } = await retro(t, {
    shell: { CLAUDE_CODE_OAUTH_TOKEN: "", ANTHROPIC_API_KEY: " " },
  });
  assert.ok(run.kind === "refused", JSON.stringify(run));
  for (const text of [
    "claude setup-token",
    ".sandcastle/.env",
    "CLAUDE_CODE_OAUTH_TOKEN",
    "ANTHROPIC_API_KEY",
  ]) {
    assert.ok(run.reason.includes(text), run.reason);
  }
  assert.deepEqual([requests, asked], [0, []]);
});

test("a cycle that can't be staged stops the retro before its agent", async (t) => {
  const { run, asked, summary } = await retro(t, {
    request: POST,
    change: (cycle) => {
      cycle.issues = [retroTicketOf(9)];
    },
  });
  const reason = `PR #9 already has an open retro ticket, ${RETRO_TICKET.url}: close it to post another`;
  assert.deepEqual(run, { kind: "refused", reason });
  assert.deepEqual(asked, []);
  assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: reason, posted: false });
});

test("a cycle that can't be read fails the retro before its agent", async (t) => {
  const { run, asked, summary } = await retro(t, {
    change: (cycle) => {
      cycle.broken = { answer: "PR #9", how: "timeout" };
    },
  });
  assert.ok(run.kind === "failed", JSON.stringify(run));
  assert.ok(run.reason.startsWith("can't read PR #9: "), run.reason);
  assert.deepEqual(asked, []);
  assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: run.reason });
});

const EXITED = "claude-code exited with code 1:\nclaude: unrecognized model";
const SAID_BEFORE = '{"type":"assistant","message":{"id":"m1","content":[]}}';
const IDLE =
  "Agent idle for 600 seconds — no output received. Increase the idleTimeoutSeconds option to allow longer silences.";

for (const [how, lines, error, reason] of [
  ["crashes", [], EXITED, "claude-code exited with code 1: claude: unrecognized model"],
  [
    "is refused by Anthropic",
    [
      SAID_BEFORE,
      '{"type":"result","subtype":"success","is_error":true,"result":"Failed to authenticate. API Error: 401 Invalid bearer token"}',
    ],
    EXITED,
    "Failed to authenticate. API Error: 401 Invalid bearer token",
  ],
  [
    "reports several errors",
    [
      '{"type":"result","subtype":"error_during_execution","is_error":true,"errors":["overloaded","gave up"]}',
    ],
    EXITED,
    "overloaded; gave up",
  ],
  ["is silent for 10 minutes", [SAID_BEFORE, "not JSON"], IDLE, IDLE],
  [
    "reaches the turn limit",
    [
      '{"type":"result","subtype":"error_max_turns","is_error":true,"errors":["Reached maximum number of turns (80)"]}',
      SAID_BEFORE,
    ],
    EXITED,
    "Reached maximum number of turns (80)",
  ],
] as const) {
  test(`nothing is filed when the agent ${how}, and the run summary says why`, async (t) => {
    const { run, asked, printed, github, summary, transcript } = await retro(t, {
      request: POST,
      agentAnswers: (_session, say) => {
        for (const line of lines) say(line);
        throw new Error(error);
      },
    });
    assert.deepEqual(run, { kind: "failed", reason: `the agent failed: ${reason}` });
    assert.equal(asked.length, 1);
    assert.deepEqual([printed, github.writes, transcript], [[], [], undefined]);
    assert.partialDeepStrictEqual(summary, {
      outcome: "failure",
      detail: `the agent failed: ${reason}`,
      posted: false,
    });
  });
}

test("nothing is filed when the report is invalid, and the run summary says why", async (t) => {
  const { run, printed, github, summary, transcript } = await retro(t, {
    request: POST,
    agentAnswers: (sessionFile) => ({
      output: reporting("Fixed <b>it</b>", {
        ...LINT,
        change: "Edit /srv/dev/notes.",
        problem: `It is in:${sessionFile}`,
      }),
      sessionFile,
    }),
  });
  assert.deepEqual(run, {
    kind: "failed",
    reason:
      "invalid report: summary: HTML/tags are not allowed; proposals[0].problem: contains a local/absolute path; proposals[0].change: contains a local/absolute path",
  });
  assert.deepEqual([printed, github.writes], [[], []]);
  assert.deepEqual(withoutTimes(summary), {
    ...RECORDED,
    outcome: "failure",
    detail: run.reason,
    posted: false,
  });
  assert.equal(transcript, SESSION);
});

for (const [how, sessionFile] of [
  ["was never captured", null],
  ["file is gone", "/no/such/session.jsonl"],
] as const) {
  test(`a run whose session ${how} is recorded without its transcript`, async (t) => {
    const { run, summary, transcript } = await retro(t, {
      agentAnswers: () => ({ output: reporting("Nothing."), sessionFile }),
    });
    assert.deepEqual(run, { kind: "printed" });
    const { tokens: _, ...recorded } = RECORDED;
    assert.deepEqual(withoutTimes(summary), {
      ...recorded,
      outcome: "report",
      detail: "0 proposals",
      posted: false,
    });
    assert.equal(transcript, undefined);
  });
}

test("a finished report is kept when the sandbox then fails to save the session", async (t) => {
  const { run, printed, summary, transcript } = await retro(t, {
    agentAnswers: (_session, say) => {
      const result = reporting("Nothing.");
      say(JSON.stringify({ type: "result", subtype: "success", is_error: false, result }));
      throw new Error("Session capture failed: no space left on device");
    },
  });
  assert.deepEqual(run, { kind: "printed" });
  assert.equal(printed.length, 1);
  assert.ok(printed[0]?.includes("Nothing.\n\n## Worth building\nNone worth building."));
  assert.partialDeepStrictEqual(summary, { outcome: "report", detail: "0 proposals" });
  assert.equal(transcript, undefined);
});

for (const [reason, line] of [
  [
    "Reached maximum number of turns (80)",
    '{"type":"result","subtype":"error_max_turns","is_error":true,"errors":["Reached maximum number of turns (80)"]}',
  ],
  [
    "API Error: 529 Overloaded",
    '{"type":"result","subtype":"success","is_error":true,"result":"API Error: 529 Overloaded"}',
  ],
] as const) {
  test(`the run fails when the sandbox carries on after an agent error: ${reason}`, async (t) => {
    const { run } = await retro(t, {
      agentAnswers: (_session, say) => {
        say(line);
        return { output: "", sessionFile: null };
      },
    });
    assert.deepEqual(run, { kind: "failed", reason: `the agent failed: ${reason}` });
  });
}

test("a filing that stops part-way fails the run, and its summary says it posted", async (t) => {
  const { run, printed, summary } = await retro(t, {
    request: POST,
    githubFails: (github) => {
      github.failures = [null, null, "refused"];
    },
  });
  const reason =
    `filing stopped part-way through ${RETRO_TICKET.url}: can't file "Lint bans bare except": ` +
    `403 Resource not accessible by personal access token; already posted: ${RETRO_TICKET.url}`;
  assert.deepEqual(run, { kind: "failed", reason });
  assert.equal(printed.length, 1);
  assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: reason, posted: true });
});

test("a filing that never starts fails the run, and its summary says nothing was posted", async (t) => {
  const { run, printed, summary } = await retro(t, {
    request: POST,
    githubFails: (github) => {
      github.failures = [null, "refused"];
    },
  });
  const reason = "filing failed: 403 Resource not accessible by personal access token";
  assert.deepEqual(run, { kind: "failed", reason });
  assert.equal(printed.length, 1);
  assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: reason, posted: false });
});

test("a run whose process exits half-way still leaves a failed run summary", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "retro-killed-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const script = join(folder, "killed.ts");
  const engine = new URL("../../interface.ts", import.meta.url).href;
  writeFileSync(
    script,
    `import { runRetro } from ${JSON.stringify(engine)};
const [folder] = process.argv.slice(2);
await runRetro(${JSON.stringify(DRY_RUN)}, {
  github: () => process.exit(130),
  claude: () => process.exit(1),
  print() {},
  checkout: folder,
  home: folder,
  settingsFile: folder + "/.env",
  stagedFilesFolder: folder + "/staged",
  localRunsFolder: folder + "/logs",
});
`,
  );
  const env = { ...process.env, ...TOKEN_IN_SHELL, ANTHROPIC_API_KEY: "", GH_TOKEN: "fake" };
  assert.throws(() => execFileSync(process.execPath, [script, folder], { stdio: "pipe", env }), {
    status: 130,
  });
  const files = readdirSync(join(folder, "logs"));
  assert.equal(files.length, 1);
  assert.partialDeepStrictEqual(
    JSON.parse(readFileSync(join(folder, "logs", files[0] ?? ""), "utf8")),
    { task: "retro", outcome: "failure", detail: "exited with code 130", posted: false },
  );
});
