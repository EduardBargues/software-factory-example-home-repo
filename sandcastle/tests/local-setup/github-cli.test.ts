import { test } from "node:test";
import assert from "node:assert/strict";
import { INSTALL, READY_GH, aMachine, assertReady, assertStopped } from "./dsl.ts";

const LOGGED_OUT = { "--version": 0, "auth status": 1 };
const BREW = { "--version": 0, "install gh": 0 };
const NO_GH = { "--version": 1, "auth status": 0 };

test("a ready machine is asked nothing", async (t) => {
  const machine = aMachine(t);
  assertReady(await machine.setUp());
  assert.deepEqual(machine.calls(), ["gh --version", "gh auth status", INSTALL]);
  assert.deepEqual(machine.questions, []);
  assert.deepEqual(machine.messages, [
    { kind: "step", text: "GitHub CLI" },
    { kind: "done", text: "gh is logged in" },
    { kind: "step", text: "Claude credential" },
    {
      kind: "done",
      text: "Using the subscription token in .sandcastle/.env (--setup changes it).",
    },
    { kind: "step", text: "Installing the engine's packages" },
  ]);
});

test("without gh or Homebrew, setup says how to install gh", async (t) => {
  const machine = aMachine(t, { programs: { gh: NO_GH } });
  assertStopped(await machine.setUp(), "refused", "gh is missing", "https://cli.github.com");
  assert.deepEqual(machine.questions, []);
});

for (const answer of ["y", " Yes "]) {
  test(`'${answer}' installs gh with Homebrew, and setup goes on`, async (t) => {
    const programs = { gh: NO_GH, brew: BREW };
    const machine = aMachine(t, { programs, answers: [answer] });
    assertReady(await machine.setUp());
    assert.deepEqual(machine.questions, [
      { text: "gh is missing. Install it with Homebrew now? [y/N] ", isAnswerSecret: false },
    ]);
    assert.deepEqual(machine.shownCalls(), ["brew install gh", INSTALL]);
    assert.deepEqual(machine.calls().slice(1, 4), [
      "brew --version",
      "brew install gh",
      "gh auth status",
    ]);
  });
}

for (const answer of ["", "n", "not yet"]) {
  test(`'${answer}' installs nothing and says how to install gh`, async (t) => {
    const machine = aMachine(t, { programs: { gh: NO_GH, brew: BREW }, answers: [answer] });
    assertStopped(await machine.setUp(), "refused", "gh is missing", "brew install gh");
    assert.ok(!machine.calls().includes("brew install gh"));
  });
}

test("a failed Homebrew install stops setup", async (t) => {
  const programs = { gh: NO_GH, brew: { ...BREW, "install gh": 1 } };
  const machine = aMachine(t, { programs, answers: ["y"] });
  assertStopped(await machine.setUp(), "failed", "'brew install gh' failed", "cli.github.com");
});

test("a logged-out gh logs in, and setup goes on", async (t) => {
  const machine = aMachine(t, { programs: { gh: { ...LOGGED_OUT, "auth login": 0 } } });
  assertReady(await machine.setUp());
  assert.deepEqual(machine.calls().slice(1, 3), ["gh auth status", "gh auth login"]);
  assert.deepEqual(machine.shownCalls(), ["gh auth login", INSTALL]);
  assert.match(machine.warnings().join(), /gh is not logged in/);
});

test("a gh login that doesn't finish stops setup", async (t) => {
  const machine = aMachine(t, { programs: { gh: { ...LOGGED_OUT, "auth login": 1 } } });
  assertStopped(
    await machine.setUp(),
    "failed",
    "gh login did not finish",
    "'gh auth login'",
    "GH_TOKEN",
  );
  assert.ok(!machine.calls().includes(INSTALL));
});

test("gh gets the GitHub token of the settings file, and no Claude credential", async (t) => {
  const machine = aMachine(t, {
    programs: { gh: READY_GH },
    settings: "GH_TOKEN=file-login\nCLAUDE_CODE_OAUTH_TOKEN=file-token\n",
    shell: { GH_TOKEN: " ", ANTHROPIC_API_KEY: "shell-key" },
  });
  assertReady(await machine.setUp());
  const environment = machine.environmentOf("gh auth status");
  assert.equal(environment.GH_TOKEN, "file-login");
  assert.equal(environment.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  assert.equal(environment.ANTHROPIC_API_KEY, undefined);
});
