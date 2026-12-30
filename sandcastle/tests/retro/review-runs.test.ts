import { test } from "node:test";
import assert from "node:assert/strict";
import { at, keptRun, missing, reviewRun, stage } from "./staging-dsl.ts";

test("a home repo review still running is found under its caller workflow", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.keptRuns = [keptRun("run-explore-7-501-1"), keptRun("run-implement-7-502-1")];
    cycle.workflows = ["agent-review.yml", "agent-review-caller.yml"];
    cycle.reviewRuns = [{ ...reviewRun(503, null), workflow: "agent-review-caller.yml" }];
  });
  assert.ok(staging.kind === "staged", JSON.stringify(staging));
  assert.deepEqual(staging.cycle.missingRuns, [missing("review", "still-running")]);
});

test("a review started the moment the PR closed is the cycle's", async (t) => {
  const { staging } = await stage(t, (cycle) => {
    cycle.reviewRuns = [reviewRun(504, null, { createdAt: at("15:00") })];
  });
  assert.ok(staging.kind === "staged", JSON.stringify(staging));
  assert.deepEqual(staging.cycle.missingRuns, [missing("review", "still-running")]);
});
