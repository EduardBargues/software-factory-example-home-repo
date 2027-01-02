import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exploreJsonSchema } from "../../interface.ts";
import {
  DRY_RUN,
  POST,
  SESSION,
  TOKEN_IN_SHELL,
  cloneOf,
  explore,
  exploreIn,
  newWorkspace,
  reporting,
} from "./run-dsl.ts";

const RECORDED = {
  schema_version: 1,
  task: "explore",
  runner: "local",
  repo: "acme/shop",
  target: { kind: "issue", number: 12 },
  model: "claude-haiku-5-5",
  tokens: { input: 5, output: 7, cache_read: 0, cache_creation: 0 },
};

const COMMENT = `## Request
Poll each configured repo once.

## Where
- \`src/app/poll.py:14-21\` — the poll pass iterates the repo list

## Blast radius
**small** — one pure function

## Door
**two-way** — trivially revertible

## Size
**1 PR** — dedupe the list

## Readiness
**Ready**

## Risks / open questions
None.

VERDICT: easy-call — one small PR`;

const FOOTER = "<sub>— local sandcastle explore runner (coexisting pilot)</sub>";

const withoutTimes = (summary: Record<string, unknown> | undefined): object => {
  const { started_at: _start, duration_ms: _duration, ...rest } = summary ?? {};
  return rest;
};

test("a dry run prints the report and posts nothing", async (t) => {
  const { run, printed, github, ticket, summary, transcript } = await explore(t, {
    request: DRY_RUN,
  });
  assert.deepEqual(run, { result: "explored", verdict: "easy-call" });
  assert.deepEqual(printed, [
    `\n===== REPORT (issue #12) =====\n\n${COMMENT}\n\n======================================\n`,
  ]);
  assert.deepEqual(github.writes, []);
  assert.deepEqual(ticket.labels, ["agent:explore"]);
  assert.deepEqual(withoutTimes(summary), {
    ...RECORDED,
    outcome: "verdict",
    detail: "easy-call",
    posted: false,
  });
  assert.equal(transcript, SESSION);
});

test("a post prints the report, and comments it with the next step", async (t) => {
  const { printed, ticket, summary } = await explore(t);
  assert.equal(printed.length, 1);
  assert.deepEqual(ticket.comments, [
    `${COMMENT}\n\n✅ **Next step:** none for you: implement starts on its own.\n\n${FOOTER}`,
  ]);
  assert.deepEqual(withoutTimes(summary), {
    ...RECORDED,
    outcome: "verdict",
    detail: "easy-call",
    posted: true,
  });
});

const ALREADY_BUILT = reporting({
  built: [{ path: "src/poll.py", note: "polls once" }],
  verdict: { value: "already-built", reason: "it exists" },
});

test("a post of an already-built ticket closes it as completed", async (t) => {
  const { run, ticket } = await explore(t, {
    agentAnswers: ({ sessionFile }) => ({ output: ALREADY_BUILT, sessionFile }),
  });
  assert.deepEqual(run, { result: "explored", verdict: "already-built" });
  assert.match(ticket.comments[0] ?? "", /\n## Already built\n- `src\/poll\.py` — polls once\n/);
  assert.ok(
    ticket.comments[0]?.includes(
      "\n\n✅ **Next step:** none: the behaviour already exists, so the ticket is closed as completed.\n\n",
    ),
  );
  assert.deepEqual(ticket.labels, ["agent:explore", "sf:local", "verdict:already-built"]);
  assert.partialDeepStrictEqual(ticket, { state: "closed", state_reason: "completed" });
});

test("the agent gets the ticket, explore's settings, the report schema and the hub clone to read", async (t) => {
  const { root, asked, staged } = await explore(t);
  const hub = join(root, "hub");
  assert.deepEqual(asked, [
    {
      model: "claude-haiku-5-5",
      permissionMode: "plan",
      allowedTools: ["Read", "Grep", "Glob", "Skill"],
      deniedTools: ["Bash", "Edit", "Write", "WebFetch", "WebSearch", "NotebookEdit"],
      maxTurns: 40,
      credential: { kind: "subscription-token", token: "shell-token" },
      jsonSchema: exploreJsonSchema,
      branch: "sandcastle-explore/issue-12",
      sandbox: { mounts: [{ hostPath: hub, sandboxPath: hub, readonly: true }] },
      skillsFolder: hub,
    },
  ]);
  assert.equal(
    staged?.ticket,
    "# Ticket #12\n\n## Title\nPoll each repo once\n\n## Body\nBody of Poll each repo once\n",
  );
});

test("a ticket with no body is staged with an empty body", async (t) => {
  const { staged } = await explore(t, {
    change: ({ ticket }) => {
      ticket.body = "";
    },
  });
  assert.equal(staged?.ticket, "# Ticket #12\n\n## Title\nPoll each repo once\n\n## Body\n\n");
});

test("a request without a repo is about the checkout's own", async (t) => {
  const { run, summary } = await explore(t, {
    request: { ...DRY_RUN, repo: null },
    change: (workspace) => cloneOf(workspace, "acme/shop"),
  });
  assert.equal(run.result, "explored");
  assert.equal(summary?.repo, "acme/shop");
});

test("a request without a repo is refused when the checkout has no GitHub origin", async (t) => {
  const { run, root, requests, summary } = await explore(t, {
    request: { ...DRY_RUN, repo: null },
  });
  const reason = `the origin of ${root} is not a GitHub repo: name the ticket's repo with --repo owner/name`;
  assert.deepEqual(run, { result: "refused", reason });
  assert.deepEqual([requests, summary], [[], undefined]);
});

test("a PR is refused before the agent runs, and the run summary says why", async (t) => {
  const { run, asked, summary } = await explore(t, {
    change: ({ ticket }) => {
      ticket.isPullRequest = true;
    },
  });
  const reason = "#12 is a PR, not a ticket";
  assert.deepEqual(run, { result: "refused", reason });
  assert.deepEqual(asked, []);
  assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: reason, posted: false });
});

test("a ticket whose blockers can't be read fails before the agent runs", async (t) => {
  const { run, asked } = await explore(t, {
    change: ({ github, ticket }) => {
      github.blockersAnswers.set(ticket.number, () =>
        Response.json({ message: "Forbidden" }, { status: 403 }),
      );
    },
  });
  const reason = "can't read the blockers of ticket #12: 403 Forbidden";
  assert.deepEqual(run, { result: "failed", reason });
  assert.deepEqual(asked, []);
});

test("every open blocker is named", async (t) => {
  const { run } = await explore(t, {
    change: ({ github, ticket }) => {
      for (const number of [7, 8]) {
        github.issues.push({ ...ticket, number, blockers: [], labels: [] });
        ticket.blockers.push({ repo: "acme/shop", number });
      }
    },
  });
  const reason = "ticket #12 is blocked by acme/shop#7, acme/shop#8";
  assert.deepEqual(run, { result: "refused", reason });
});

test("a read that times out is tried again", async (t) => {
  const { run } = await explore(t, {
    change: ({ github }) => {
      github.failures = ["timeout", null, null, "timeout"];
    },
  });
  assert.equal(run.result, "explored");
});

test("settings in the file count, over empty ones in the shell", async (t) => {
  const { asked, summary } = await explore(t, {
    shell: { ANTHROPIC_API_KEY: "" },
    change: ({ settingsFile }) =>
      writeFileSync(settingsFile, "ANTHROPIC_API_KEY=file-key\nSANDCASTLE_EXPLORE_MODEL=opus\n"),
  });
  assert.partialDeepStrictEqual(asked[0], {
    credential: { kind: "api-key", key: "file-key" },
    model: "opus",
  });
  assert.equal(summary?.model, "opus");
});

test("the shell's settings win over the file's, unless they are empty", async (t) => {
  const { asked } = await explore(t, {
    shell: {
      CLAUDE_CODE_OAUTH_TOKEN: "shell-token",
      ANTHROPIC_API_KEY: "",
      SANDCASTLE_EXPLORE_MODEL: "sonnet",
    },
    change: ({ settingsFile }) =>
      writeFileSync(
        settingsFile,
        "CLAUDE_CODE_OAUTH_TOKEN=file-token\nSANDCASTLE_EXPLORE_MODEL=opus\n",
      ),
  });
  assert.partialDeepStrictEqual(asked[0], {
    credential: { kind: "subscription-token", token: "shell-token" },
    model: "sonnet",
  });
});

test("empty settings leave the file's credential and the default model", async (t) => {
  const { asked } = await explore(t, {
    shell: { CLAUDE_CODE_OAUTH_TOKEN: "", SANDCASTLE_EXPLORE_MODEL: " " },
    change: ({ settingsFile }) =>
      writeFileSync(
        settingsFile,
        "CLAUDE_CODE_OAUTH_TOKEN=file-token\nANTHROPIC_API_KEY=\nSANDCASTLE_EXPLORE_MODEL=\n",
      ),
  });
  assert.partialDeepStrictEqual(asked[0], {
    credential: { kind: "subscription-token", token: "file-token" },
    model: "claude-haiku-5-5",
  });
});

test("a GitHub token in the settings file is the one GitHub gets", async (t) => {
  const { run } = await explore(t, {
    change: ({ settingsFile }) => {
      writeFileSync(settingsFile, `GH_TOKEN=${process.env.GH_TOKEN}\n`);
      process.env.GH_TOKEN = "";
    },
  });
  assert.equal(run.result, "explored");
});

test("a settings file that can't be read is refused", async (t) => {
  const { run, requests } = await explore(t, {
    change: ({ settingsFile }) => {
      mkdirSync(settingsFile);
    },
  });
  assert.ok(run.result === "refused", JSON.stringify(run));
  assert.match(run.reason, /should be a valid string|illegal operation on a directory/);
  assert.deepEqual(requests, []);
});

test("a malformed model is refused before GitHub is contacted", async (t) => {
  const { run, requests, summary } = await explore(t, {
    shell: { ...TOKEN_IN_SHELL, SANDCASTLE_EXPLORE_MODEL: "claude opus" },
  });
  assert.ok(run.result === "refused", JSON.stringify(run));
  assert.match(run.reason, /^invalid SANDCASTLE_EXPLORE_MODEL 'claude opus': /);
  assert.deepEqual([requests, summary], [[], undefined]);
});

test("two credentials are refused before GitHub is contacted, naming both", async (t) => {
  const { run, requests } = await explore(t, {
    shell: { ...TOKEN_IN_SHELL, ANTHROPIC_API_KEY: "shell-key" },
  });
  const reason = "both CLAUDE_CODE_OAUTH_TOKEN and ANTHROPIC_API_KEY are set: keep only one";
  assert.deepEqual(run, { result: "refused", reason });
  assert.deepEqual(requests, []);
});

test("no credential is refused before GitHub is contacted, saying how to get one", async (t) => {
  const { run, requests } = await explore(t, { shell: {} });
  assert.deepEqual(run, {
    result: "refused",
    reason: [
      "no Claude credential is set, and the sandbox can't use your Keychain login. Set one of these in your shell or in .sandcastle/.env:",
      "  CLAUDE_CODE_OAUTH_TOKEN, from `claude setup-token` (subscription billing)",
      "  ANTHROPIC_API_KEY (API billing)",
    ].join("\n"),
  });
  assert.deepEqual(requests, []);
});

const EXITED = "claude-code exited with code 1:\nclaude: unrecognized model";
const REFUSED_BY_ANTHROPIC =
  '{"type":"result","subtype":"success","is_error":true,"result":"  401  <Invalid>\\tbearer token  "}';

for (const [how, lines, reason] of [
  ["crashes", [], "claude-code exited with code 1: claude: unrecognized model"],
  ["is refused by Anthropic", [REFUSED_BY_ANTHROPIC, "not JSON"], "401 Invalid bearer token"],
] as const) {
  test(`nothing is posted when the agent ${how}, and the run summary says why`, async (t) => {
    const { run, printed, github, summary, transcript } = await explore(t, {
      agentAnswers: (_workspace, say) => {
        for (const line of lines) say(line);
        throw new Error(EXITED);
      },
    });
    const detail = `the agent failed: ${reason}`;
    assert.deepEqual(run, { result: "failed", reason: detail });
    assert.deepEqual([printed, github.writes, transcript], [[], [], undefined]);
    assert.partialDeepStrictEqual(summary, { outcome: "failure", detail, posted: false });
  });
}

test("the run fails when the sandbox carries on after an agent error", async (t) => {
  const { run } = await explore(t, {
    agentAnswers: (_workspace, say) => {
      say(REFUSED_BY_ANTHROPIC);
      return { output: "", sessionFile: null };
    },
  });
  const reason = "the agent failed: 401 Invalid bearer token";
  assert.deepEqual(run, { result: "failed", reason });
});

test("a finished report is kept when the sandbox then fails to save the session", async (t) => {
  const { run, ticket, summary, transcript } = await explore(t, {
    agentAnswers: (_workspace, say) => {
      const result = reporting();
      say(JSON.stringify({ type: "result", subtype: "success", is_error: false, result }));
      throw new Error("Session capture failed: no space left on device");
    },
  });
  assert.deepEqual(run, { result: "explored", verdict: "easy-call" });
  assert.equal(ticket.comments.length, 1);
  assert.partialDeepStrictEqual(summary, { outcome: "verdict", detail: "easy-call" });
  assert.equal(transcript, undefined);
});

test("nothing is posted from an invalid report, and the run is still recorded", async (t) => {
  const { run, printed, github, summary, transcript } = await explore(t, {
    agentAnswers: ({ root, sessionFile }) => ({
      output: reporting({ request: `see ${root}/a.py`, door: { type: "two-way", note: "<b>" } }),
      sessionFile,
    }),
  });
  const detail =
    "invalid report: request: contains a local/absolute path; door.note: HTML/tags are not allowed";
  assert.deepEqual(run, { result: "failed", reason: detail });
  assert.deepEqual([printed, github.writes], [[], []]);
  assert.deepEqual(withoutTimes(summary), {
    ...RECORDED,
    outcome: "failure",
    detail,
    posted: false,
  });
  assert.equal(transcript, SESSION);
});

test("a run says where its summary is, once, and leaves nothing behind in the process", async (t) => {
  const listeners = process.listenerCount("exit");
  const { root, logged } = await explore(t);
  assert.equal(process.listenerCount("exit"), listeners);
  const [name = ""] = readdirSync(join(root, ".sandcastle", "logs")).filter((file) =>
    file.endsWith(".json"),
  );
  assert.deepEqual(logged, [`[explore] run summary: ${join(root, ".sandcastle", "logs", name)}`]);
});

test("a run whose summary is not written doesn't say where it is", async (t) => {
  const { logged } = await explore(t, { request: { ...DRY_RUN, repo: "shop" } });
  assert.equal(logged.length, 1);
  assert.match(logged[0] ?? "", /^\[explore\] run summary is INVALID, not written:/);
});

test("a run that stops after its comment says that it posted", async (t) => {
  const workspace = newWorkspace(t);
  workspace.github.refusedLabel = "agent:implement";
  const { run, summary } = await exploreIn(t, workspace, { request: POST });
  assert.ok(run.result === "failed", JSON.stringify(run));
  assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: run.reason, posted: true });
});

test("a run whose process exits half-way still leaves a failed run summary", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "explore-killed-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const script = join(folder, "killed.ts");
  const engine = new URL("../../interface.ts", import.meta.url).href;
  writeFileSync(
    script,
    `import { runExplore } from ${JSON.stringify(engine)};
const [folder] = process.argv.slice(2);
await runExplore(${JSON.stringify(DRY_RUN)}, {
  github: () => process.exit(130),
  claude: () => process.exit(1),
  now: () => new Date(),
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
    { task: "explore", outcome: "failure", detail: "exited with code 130", posted: false },
  );
});
