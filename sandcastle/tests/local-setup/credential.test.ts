import { test } from "node:test";
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, readFileSync, statSync } from "node:fs";
import { INSTALL, SET_UP_ONLY, TOKEN_FILE, aMachine, assertReady, assertStopped } from "./dsl.ts";

const HEADER = "# Sandbox credential: gitignored, per-dev. NEVER commit. Sourced by the runner.\n";
const CLAUDE_CALLS = ["claude --version", "claude setup-token"];
const modeOf = (file: string): number => statSync(file).mode & 0o777;

const inTask = ({ CLAUDE_CODE_OAUTH_TOKEN, ANTHROPIC_API_KEY }: NodeJS.ProcessEnv) => ({
  CLAUDE_CODE_OAUTH_TOKEN,
  ANTHROPIC_API_KEY,
});
const TOKEN_ONLY = (token: string) => ({
  CLAUDE_CODE_OAUTH_TOKEN: token,
  ANTHROPIC_API_KEY: undefined,
});
const KEY_ONLY = (key: string) => ({
  CLAUDE_CODE_OAUTH_TOKEN: undefined,
  ANTHROPIC_API_KEY: key,
});

test("the stored credential wins, and the shell's other one is dropped with a warning", async (t) => {
  const shell = { ANTHROPIC_API_KEY: "shell-key", CLAUDE_CODE_OAUTH_TOKEN: "shell-token" };
  const machine = aMachine(t, { shell });
  assert.deepEqual(inTask(assertReady(await machine.setUp())), TOKEN_ONLY("file-token"));
  assert.deepEqual(machine.warnings(), [
    "Ignoring ANTHROPIC_API_KEY from your shell: the subscription token in .sandcastle/.env is used.",
  ]);
  assert.equal(readFileSync(machine.settingsFile, "utf8"), TOKEN_FILE);
});

test("a stored API key is used, and an empty token isn't one", async (t) => {
  const settings = "CLAUDE_CODE_OAUTH_TOKEN=\nexport ANTHROPIC_API_KEY=file-key\n";
  const machine = aMachine(t, { settings, shell: { CLAUDE_CODE_OAUTH_TOKEN: " " } });
  assert.deepEqual(inTask(assertReady(await machine.setUp())), KEY_ONLY("file-key"));
  assert.deepEqual(machine.warnings(), []);
});

test("without a stored credential the shell's is used, and nothing is stored", async (t) => {
  const machine = aMachine(t, { settings: null, shell: { ANTHROPIC_API_KEY: "shell-key" } });
  assert.deepEqual(inTask(assertReady(await machine.setUp())), KEY_ONLY("shell-key"));
  assert.ok(!existsSync(machine.settingsFile));
  assert.deepEqual(machine.questions, []);
  const used = { kind: "done", text: "Using the Anthropic API key from your shell." } as const;
  assert.deepEqual(machine.messages[3], used);
});

const BOTH = { CLAUDE_CODE_OAUTH_TOKEN: "fake-token", ANTHROPIC_API_KEY: "fake-key" };
const BOTH_IN_FILE = "CLAUDE_CODE_OAUTH_TOKEN=fake-token\nANTHROPIC_API_KEY=fake-key\n";
for (const [place, machineWithBoth] of [
  [".sandcastle/.env", { settings: BOTH_IN_FILE }],
  ["your shell", { settings: null, shell: BOTH }],
] as const) {
  test(`two credentials in ${place} are refused`, async (t) => {
    const machine = aMachine(t, machineWithBoth);
    assert.deepEqual(await machine.setUp(), {
      result: "refused",
      reason: `both CLAUDE_CODE_OAUTH_TOKEN and ANTHROPIC_API_KEY are set in ${place}, so it isn't clear which account pays: run ./.sandcastle/start.sh --setup to keep one`,
    });
    assert.ok(!machine.calls().includes(INSTALL));
  });
}

for (const answer of ["", "1"]) {
  test(`'${answer}' picks the subscription token, mints it and stores it`, async (t) => {
    const shell = { ANTHROPIC_API_KEY: " " };
    const machine = aMachine(t, { settings: null, shell, answers: [answer, " new-token "] });
    assert.deepEqual(inTask(assertReady(await machine.setUp())), TOKEN_ONLY("new-token"));
    const stored = readFileSync(machine.settingsFile, "utf8");
    assert.equal(stored, `${HEADER}CLAUDE_CODE_OAUTH_TOKEN=new-token\n`);
    assert.equal(modeOf(machine.settingsFile), 0o600);
    assert.deepEqual(machine.calls().slice(2, 4), CLAUDE_CALLS);
    assert.deepEqual(machine.shownCalls(), ["claude setup-token", INSTALL]);
    assert.deepEqual(machine.questions, [
      { text: "Choose [1/2]: ", isAnswerSecret: false },
      {
        text: "Paste the subscription token (input hidden), or press Enter to abort: ",
        isAnswerSecret: true,
      },
    ]);
    assert.deepEqual(machine.messages.slice(3, 9), [
      {
        kind: "warning",
        text: "The sandbox needs its own Claude credential: it can't use your Keychain login.",
      },
      { kind: "info", text: "Which Claude credential should the local agents use?" },
      {
        kind: "info",
        text: "  1) subscription token: claude setup-token, subscription billing (default)",
      },
      { kind: "info", text: "  2) Anthropic API key: API billing" },
      {
        kind: "info",
        text: "Follow the browser prompt, then copy the token that claude setup-token prints.",
      },
      {
        kind: "done",
        text: "Saved the subscription token to .sandcastle/.env, readable only by you. It will never be committed.",
      },
    ]);
  });
}

test("an answer that is neither kind is asked again", async (t) => {
  const machine = aMachine(t, { settings: null, answers: ["3", "12", "2", "new-key"] });
  assert.deepEqual(inTask(assertReady(await machine.setUp())), KEY_ONLY("new-key"));
  assert.equal(machine.questions.length, 4);
  assert.deepEqual(machine.warnings().slice(1), [
    "Answer 1 or 2 (Enter picks 1).",
    "Answer 1 or 2 (Enter picks 1).",
  ]);
  assert.ok(!machine.calls().some((call) => call.startsWith("claude")));
});

test("--setup replaces the stored credential, keeps the other settings and installs nothing", async (t) => {
  const settings = [
    "# Sandbox credential — gitignored",
    "SANDCASTLE_EXPLORE_MODEL=opus",
    "# about ANTHROPIC_API_KEY=",
    'NOTE="two',
    "",
    'lines" # Sandbox credential',
    "  export CLAUDE_CODE_OAUTH_TOKEN = old-token",
    "export \tANTHROPIC_API_KEY=older-key",
    "",
    "ANTHROPIC_API_KEY=old-key",
    "MY_ANTHROPIC_API_KEY=mine",
    "",
    "",
  ].join("\n");
  const machine = aMachine(t, { settings, answers: ["2", "new-key"] });
  assertReady(await machine.setUp(SET_UP_ONLY));
  assert.equal(
    readFileSync(machine.settingsFile, "utf8"),
    `${HEADER}SANDCASTLE_EXPLORE_MODEL=opus\n# about ANTHROPIC_API_KEY=\nNOTE="two\n\nlines" # Sandbox credential\n\nMY_ANTHROPIC_API_KEY=mine\nANTHROPIC_API_KEY=new-key\n`,
  );
  assert.equal(modeOf(machine.settingsFile), 0o600);
  assert.deepEqual(machine.calls(), ["gh --version", "gh auth status"]);
  assert.equal(
    (await aMachine(t, { settings: readFileSync(machine.settingsFile, "utf8") }).setUp()).result,
    "ready",
  );
});

test("without the claude CLI, setup says how to get a token and still takes one", async (t) => {
  const programs = { claude: { "--version": 1 } };
  const machine = aMachine(t, { settings: null, programs, answers: ["1", "new-token"] });
  assertReady(await machine.setUp());
  assert.match(machine.warnings()[1] ?? "", /isn't installed.*'claude setup-token'/);
  assert.ok(!machine.calls().includes("claude setup-token"));
});

test("a claude setup-token that doesn't finish still lets the developer paste a token", async (t) => {
  const programs = { claude: { "--version": 0, "setup-token": 1 } };
  const machine = aMachine(t, { settings: null, programs, answers: ["1", "new-token"] });
  assert.deepEqual(inTask(assertReady(await machine.setUp())), TOKEN_ONLY("new-token"));
  assert.match(machine.warnings()[1] ?? "", /setup-token did not finish/);
});

for (const [answer, label] of [
  ["1", "subscription token"],
  ["2", "Anthropic API key"],
]) {
  test(`pasting nothing for the ${label} stops setup and stores nothing`, async (t) => {
    const machine = aMachine(t, { settings: null, answers: [answer ?? "", " "] });
    assertStopped(await machine.setUp(), "refused", `no ${label} was entered`);
    assert.ok(!existsSync(machine.settingsFile));
  });
}

test("without a terminal to ask in, setup is refused and says where to run it", async (t) => {
  const end = await aMachine(t, { settings: null }).setUp();
  assertStopped(end, "refused", "no answer to 'Choose [1/2]:'", "start.sh --setup");
});

test("a settings file that can't be read is refused before gh is touched", async (t) => {
  const machine = aMachine(t, { settings: null });
  mkdirSync(machine.settingsFile);
  assertStopped(await machine.setUp(), "refused", "can't read your settings file", "EISDIR");
  assert.deepEqual(machine.calls(), []);
});

test("a settings file that can't be written fails without showing the secret", async (t) => {
  const machine = aMachine(t, { settings: null, answers: ["2", "fake-secret"] });
  chmodSync(machine.folder, 0o500);
  const end = await machine.setUp();
  chmodSync(machine.folder, 0o700);
  assertStopped(end, "failed", "can't save your settings file", "EACCES");
  assert.ok(!JSON.stringify([end, machine.messages]).includes("fake-secret"));
});

test("the task gets the shell and the settings file, the shell's values first", async (t) => {
  const settings = `${TOKEN_FILE}SANDCASTLE_EXPLORE_MODEL=opus\nHTTPS_PROXY=file-proxy\nEMPTY=file\n`;
  const shell = { HTTPS_PROXY: "shell-proxy", EMPTY: "", EDITOR: "vi" };
  const environment = assertReady(await aMachine(t, { settings, shell }).setUp());
  assert.partialDeepStrictEqual(environment, {
    SANDCASTLE_EXPLORE_MODEL: "opus",
    HTTPS_PROXY: "shell-proxy",
    EMPTY: "file",
    EDITOR: "vi",
  });
});
