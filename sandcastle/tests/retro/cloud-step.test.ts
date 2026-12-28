import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const CLI = fileURLToPath(new URL("../../retro-report-cli.ts", import.meta.url));

function newFolder(t: TestContext): string {
  const folder = mkdtempSync(join(tmpdir(), "retro-report-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}

test("the cloud's step for an invalid retro report says why, as plain text for the kept summary", (t) => {
  const folder = newFolder(t);
  const [report, cycle] = [join(folder, "report.json"), join(folder, "cycle.json")];
  writeFileSync(report, "<p>\nnot json");
  writeFileSync(cycle, JSON.stringify({ repo: "acme/shop" }));
  const step = spawnSync(process.execPath, [CLI, "post", report, cycle], { encoding: "utf8" });
  assert.equal(step.status, 1);
  const [outcome, detail = "", posted] = step.stdout.split("\n");
  assert.equal(outcome, "outcome=failure");
  assert.match(detail, /^detail=invalid report: the agent output is not valid JSON \([^<>]*\)$/);
  assert.equal(posted, "posted=false");
});

test("the cloud's retro step refuses a call it does not know, with its usage", () => {
  const step = spawnSync(process.execPath, [CLI, "post"], { encoding: "utf8" });
  assert.equal(step.status, 2);
  assert.equal(step.stdout, "");
  assert.match(step.stderr, /^usage: retro-report-cli\.ts /);
});
