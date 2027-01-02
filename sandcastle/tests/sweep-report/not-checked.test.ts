import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { renderSweepPrBody } from "../../interface.ts";
import { HOME, SWEPT, aSweptBranch, report } from "./dsl.ts";

test("a base commit the branch doesn't come from is refused", async (t) => {
  const branch = aSweptBranch(t);
  for (const baseCommit of ["", "0".repeat(40), "--output=x", branch.commitOutsideTheBranch()]) {
    assert.deepEqual(await branch.render(report(), { baseCommit }), {
      result: "refused",
      reason: "base-not-in-branch",
    });
  }
});

test("a base without a readable comment baseline is refused", async (t) => {
  for (const baseline of [
    null,
    "{",
    "[]",
    JSON.stringify({ files: { [SWEPT]: "4" } }),
    JSON.stringify({ files: { [SWEPT]: -4 } }),
  ]) {
    assert.deepEqual(await aSweptBranch(t, { baseline }).render(report()), {
      result: "refused",
      reason: "baseline-unreadable",
    });
  }
});

test("a file the base's baseline doesn't list is refused", async (t) => {
  const branch = aSweptBranch(t);
  for (const sweptFile of ["", "missing.sh", `./${SWEPT}`, join(branch.checkoutFolder, SWEPT)]) {
    assert.deepEqual(await branch.render(report(), { sweptFile }), {
      result: "refused",
      reason: "file-not-in-baseline",
    });
  }
});

test("a file the base's baseline allows no comments is refused", async (t) => {
  const baseline = JSON.stringify({ files: { [SWEPT]: 0 } });
  assert.deepEqual(await aSweptBranch(t, { baseline }).render(report()), {
    result: "refused",
    reason: "file-not-in-baseline",
  });
});

test("a branch that left the swept file as it was is refused", async (t) => {
  assert.deepEqual(await aSweptBranch(t, { after: {} }).render(report()), {
    result: "refused",
    reason: "file-unchanged",
  });
});

test("git's error is given when git can't read the checkout", async (t) => {
  const checkoutFolder = mkdtempSync(join(tmpdir(), "not-a-repo-"));
  t.after(() => rmSync(checkoutFolder, { recursive: true }));
  const rendering = await renderSweepPrBody(
    { report: JSON.stringify(report()), sweptFile: SWEPT, baseCommit: "abc1234" },
    { checkoutFolder, homeFolder: HOME },
  );
  assert.equal(rendering.result, "failed");
  assert.match(rendering.result === "failed" ? rendering.gitError : "", /not a git repository/);
});

test("git's error is given when git can't even start", async (t) => {
  const rendering = await aSweptBranch(t).render(report(), { baseCommit: "abc\0" });
  assert.equal(rendering.result, "failed");
  assert.match(rendering.result === "failed" ? rendering.gitError : "", /null bytes/);
});
