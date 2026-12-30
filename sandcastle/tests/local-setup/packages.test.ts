import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { INSTALL, aMachine, assertReady, assertStopped } from "./dsl.ts";

const installsOf = (machine: ReturnType<typeof aMachine>): number =>
  machine.calls().filter((call) => call === INSTALL).length;

test("the engine's packages are installed once, in the engine's folder", async (t) => {
  const machine = aMachine(t);
  assertReady(await machine.setUp());
  assertReady(await machine.setUp());
  assert.equal(installsOf(machine), 1);
  assert.equal(machine.folderOf(INSTALL), machine.folder);
});

test("a new lockfile installs the packages again", async (t) => {
  const machine = aMachine(t);
  assertReady(await machine.setUp());
  writeFileSync(machine.lockfile, "lock 2");
  assertReady(await machine.setUp());
  assert.equal(installsOf(machine), 2);
});

test("packages an older engine installed are not installed again", async (t) => {
  const machine = aMachine(t);
  const sha256OfLock1 = "8f1a5407a10272afc6247f5a8f46a96e1342ab8ec473abaa9e55f312cfa6390d";
  mkdirSync(join(machine.folder, "node_modules"));
  const stamp = join(machine.folder, "node_modules", ".sandcastle-npm-ci-stamp");
  writeFileSync(stamp, `${sha256OfLock1}\n`);
  assertReady(await machine.setUp());
  assert.equal(installsOf(machine), 0);
});

test("installing sees the settings but no Claude credential", async (t) => {
  const settings = "CLAUDE_CODE_OAUTH_TOKEN=file-token\nHTTPS_PROXY=file-proxy\n";
  const machine = aMachine(t, { settings, shell: { ANTHROPIC_API_KEY: "shell-key" } });
  assertReady(await machine.setUp());
  const environment = machine.environmentOf(INSTALL);
  assert.equal(environment.HTTPS_PROXY, "file-proxy");
  assert.equal(environment.CLAUDE_CODE_OAUTH_TOKEN, undefined);
  assert.equal(environment.ANTHROPIC_API_KEY, undefined);
});

test("a failed install stops setup, and the next start tries again", async (t) => {
  const machine = aMachine(t, { programs: { npm: { "ci --omit=dev": 1 } } });
  assertStopped(await machine.setUp(), "failed", "'npm ci' failed", machine.folder);
  assertStopped(await machine.setUp(), "failed", "'npm ci' failed");
  assert.equal(installsOf(machine), 2);
});

test("an engine without its lockfile is incomplete", async (t) => {
  const machine = aMachine(t);
  rmSync(machine.lockfile);
  assertStopped(await machine.setUp(), "failed", "the engine is incomplete", machine.lockfile);
  assert.equal(installsOf(machine), 0);
});

test("setup loads before any package is installed", (t) => {
  const engine = mkdtempSync(join(tmpdir(), "bare-engine-"));
  t.after(() => rmSync(engine, { recursive: true }));
  for (const name of ["package.json", "onboard.ts", "local-setup"]) {
    const source = fileURLToPath(new URL(`../../${name}`, import.meta.url));
    cpSync(source, join(engine, name), { recursive: true });
  }
  execFileSync(process.execPath, [join(engine, "onboard.ts"), "--help"], { stdio: "pipe" });
});
