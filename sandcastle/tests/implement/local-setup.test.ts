import { test } from "node:test";
import assert from "node:assert/strict";
import { TOKEN_IN_SHELL, implement } from "./run-dsl.ts";

test("settings in the file count", async (t) => {
  const settingsFile =
    "ANTHROPIC_API_KEY=file-key\nSANDCASTLE_IMPLEMENT_MODEL=sonnet\nSANDCASTLE_IMPLEMENT_MAX_TURNS=12\n";
  const { asked, summary } = await implement(t, { shell: {}, settingsFile });
  assert.partialDeepStrictEqual(asked[0], {
    credential: { kind: "api-key", key: "file-key" },
    model: "sonnet",
    maxTurns: 12,
  });
  assert.equal(summary?.model, "sonnet");
});

test("the shell's settings win over the file's", async (t) => {
  const { asked } = await implement(t, {
    shell: { ...TOKEN_IN_SHELL, SANDCASTLE_IMPLEMENT_MODEL: "sonnet" },
    settingsFile: "CLAUDE_CODE_OAUTH_TOKEN=file-token\nSANDCASTLE_IMPLEMENT_MODEL=opus\n",
  });
  assert.partialDeepStrictEqual(asked[0], {
    credential: { kind: "subscription-token", token: "shell-token" },
    model: "sonnet",
  });
});

test("empty settings leave the file's, or the defaults", async (t) => {
  const { asked } = await implement(t, {
    shell: { CLAUDE_CODE_OAUTH_TOKEN: "", ANTHROPIC_API_KEY: "", SANDCASTLE_IMPLEMENT_MODEL: " " },
    settingsFile: "CLAUDE_CODE_OAUTH_TOKEN=file-token\nSANDCASTLE_IMPLEMENT_MAX_TURNS=\n",
  });
  assert.partialDeepStrictEqual(asked[0], {
    credential: { kind: "subscription-token", token: "file-token" },
    model: "claude-opus-5-6",
    maxTurns: 250,
  });
});

test("a GitHub token in the settings file is the one GitHub gets", async (t) => {
  assert.equal((await implement(t, { isGithubTokenInFile: true })).run.result, "committed");
});

test("a settings file that can't be read is refused", async (t) => {
  const { run, requests } = await implement(t, { isSettingsFileUnreadable: true });
  assert.ok(run.result === "refused", JSON.stringify(run));
  assert.match(run.reason, /\.sandcastle\/\.env/);
  assert.equal(requests, 0);
});

for (const limit of ["0", "2.5", "lots"]) {
  test(`a turn limit of ${limit} is refused before GitHub is contacted`, async (t) => {
    const { run, requests, asked, summary } = await implement(t, {
      shell: { ...TOKEN_IN_SHELL, SANDCASTLE_IMPLEMENT_MAX_TURNS: limit },
    });
    assert.ok(run.result === "refused", JSON.stringify(run));
    const start = `invalid SANDCASTLE_IMPLEMENT_MAX_TURNS '${limit}': `;
    assert.ok(run.reason.startsWith(start), run.reason);
    assert.deepEqual([requests, asked, summary], [0, [], undefined]);
  });
}

test("two credentials are refused before GitHub is contacted, naming both", async (t) => {
  const { run, requests, asked } = await implement(t, {
    settingsFile: "ANTHROPIC_API_KEY=file-key\n",
  });
  assert.deepEqual(run, {
    result: "refused",
    reason: "both CLAUDE_CODE_OAUTH_TOKEN and ANTHROPIC_API_KEY are set: keep only one",
  });
  assert.deepEqual([requests, asked], [0, []]);
});

test("no credential is refused before GitHub is contacted, saying how to get one", async (t) => {
  const { run, requests, asked } = await implement(t, {
    shell: { CLAUDE_CODE_OAUTH_TOKEN: "", ANTHROPIC_API_KEY: " " },
  });
  assert.ok(run.result === "refused", JSON.stringify(run));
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
