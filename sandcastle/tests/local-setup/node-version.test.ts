import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { aMachine, assertReady, assertStopped } from "./dsl.ts";

for (const nodeVersion of ["v24.0.0", "v25.9.0", "v100.1.0"]) {
  test(`Node ${nodeVersion} is new enough`, async (t) => {
    assertReady(await aMachine(t, { nodeVersion }).setUp());
  });
}

for (const nodeVersion of ["v23.11.0", "v22.18.0", "v9.0.0"]) {
  test(`Node ${nodeVersion} stops setup before anything else, saying what is needed`, async (t) => {
    const machine = aMachine(t, { nodeVersion, settings: null });
    mkdirSync(machine.settingsFile);
    const end = await machine.setUp();
    assertStopped(end, "refused", `Node ${nodeVersion} is too old`, "needs Node >= 24");
    assert.deepEqual([machine.calls(), machine.messages, machine.questions], [[], [], []]);
  });
}
