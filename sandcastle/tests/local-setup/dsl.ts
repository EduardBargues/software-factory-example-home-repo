import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setUpLocalFactory } from "../../interface.ts";
import type { LocalCommand, LocalSetupEnd, SetupMessage, SetupQuestion } from "../../interface.ts";
import { fakePrograms } from "../fakes/programs.ts";

export const RUN: LocalCommand = { kind: "run", task: "poll", taskArguments: [] };
export const SET_UP_ONLY: LocalCommand = { kind: "set-up-only" };
export const TOKEN_FILE = "CLAUDE_CODE_OAUTH_TOKEN=file-token\n";
export const READY_GH = { "--version": 0, "auth status": 0 };
export const INSTALL = "npm ci --omit=dev";

const READY_PROGRAMS = {
  gh: READY_GH,
  npm: { "ci --omit=dev": 0 },
  claude: { "--version": 0, "setup-token": 0 },
};

type Machine = {
  nodeVersion?: string;
  shell?: Record<string, string>;
  settings?: string | null;
  programs?: Record<string, Record<string, number>>;
  answers?: string[];
};

export function aMachine(t: TestContext, machine: Machine = {}) {
  const { nodeVersion = "v24.0.0", shell = {}, settings = TOKEN_FILE, answers = [] } = machine;
  const folder = realpathSync(mkdtempSync(join(tmpdir(), "local-setup-")));
  t.after(() => rmSync(folder, { recursive: true }));
  const settingsFile = join(folder, ".env");
  const lockfile = join(folder, "package-lock.json");
  writeFileSync(lockfile, "lock 1");
  if (settings !== null) writeFileSync(settingsFile, settings, { mode: 0o644 });
  const programs = fakePrograms(t, { ...READY_PROGRAMS, ...machine.programs });
  const messages: SetupMessage[] = [];
  const questions: SetupQuestion[] = [];
  const dependencies = {
    nodeVersion,
    environment: { PATH: programs.folder, ...shell },
    engineFolder: folder,
    settingsFile,
    print: (message: SetupMessage) => void messages.push(message),
    ask: async (question: SetupQuestion) => {
      questions.push(question);
      return answers.shift() ?? assert.fail("no terminal");
    },
  };
  return {
    folder,
    settingsFile,
    lockfile,
    messages,
    questions,
    calls: () => programs.calls().map(({ call }) => call),
    shownCalls: () => programs.calls().flatMap(({ call, isShown }) => (isShown ? [call] : [])),
    environmentOf: (wanted: string) =>
      programs.calls().find(({ call }) => call === wanted)?.environment ??
      assert.fail(`${wanted} was not run`),
    folderOf: (wanted: string) => programs.calls().find(({ call }) => call === wanted)?.folder,
    warnings: () => messages.flatMap(({ kind, text }) => (kind === "warning" ? [text] : [])),
    async setUp(command: LocalCommand = RUN): Promise<LocalSetupEnd> {
      const end = await setUpLocalFactory(command, dependencies);
      programs.calls();
      return end;
    },
  };
}

export function assertReady(end: LocalSetupEnd): NodeJS.ProcessEnv {
  assert.ok(end.result === "ready", JSON.stringify(end));
  return end.taskEnvironment;
}

export function assertStopped(
  end: LocalSetupEnd,
  result: "refused" | "failed",
  ...fragments: string[]
): void {
  assert.ok(end.result === result, JSON.stringify(end));
  for (const fragment of fragments) assert.ok(end.reason.includes(fragment), end.reason);
}
