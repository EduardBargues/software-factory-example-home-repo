// Deterministic tests for the unified loop's selection logic (poll.ts) — no gh, no network.
// Run: (cd sandcastle && npm test)   — uses the built-in node:test runner, no dependencies.
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCandidates, pickNext, heartbeat, attemptKey } from "./poll.ts";
import type { Candidate } from "./poll.ts";

const L = (...names: string[]): { name: string }[] => names.map((name) => ({ name }));
const order = (cs: readonly Candidate[]): string[] => cs.map((c) => `${c.stage}#${c.number}`);
const never = () => 0;

test("priority: review PRs > implement issues > explore issues; oldest first within a stage", () => {
  const { candidates } = buildCandidates({
    reviewPrs: [
      { number: 90, isDraft: true },
      { number: 80, isDraft: true },
    ],
    implementIssues: [
      { number: 12, labels: [] },
      { number: 7, labels: [] },
    ],
    exploreIssues: [{ number: 3, labels: [] }],
    openPrHeads: [],
  });
  assert.deepEqual(order(candidates), [
    "review#80",
    "review#90",
    "implement#7",
    "implement#12",
    "explore#3",
  ]);
});

test("review dedup: a ready (non-draft) PR is excluded", () => {
  const { candidates, excluded } = buildCandidates({
    reviewPrs: [
      { number: 78, isDraft: false },
      { number: 79, isDraft: true },
    ],
  });
  assert.deepEqual(order(candidates), ["review#79"]);
  assert.equal(excluded[0]?.reason, "already ready (reviewed)");
});

test("implement dedup: an open PR on sandcastle-implement/issue-N excludes issue N only", () => {
  const { candidates, excluded } = buildCandidates({
    implementIssues: [
      { number: 76, labels: [] },
      { number: 77, labels: [] },
    ],
    openPrHeads: ["sandcastle-implement/issue-76", "agent/implement/issue-77", "feature/x"],
  });
  // Cloud's agent/implement/issue-77 is a different namespace (ADR-0008) — doesn't dedup local.
  assert.deepEqual(order(candidates), ["implement#77"]);
  assert.equal(excluded[0]?.reason, "open PR exists");
});

test("explore dedup: any verdict:* label excludes the issue", () => {
  const { candidates } = buildCandidates({
    exploreIssues: [
      { number: 1, labels: L("sf:local", "agent:explore", "verdict:ready") },
      { number: 2, labels: L("sf:local", "agent:explore") },
    ],
  });
  assert.deepEqual(order(candidates), ["explore#2"]);
});

test("attempted-set is keyed per stage (issue #5 explored ≠ issue #5 implemented)", () => {
  const attempted = new Set([attemptKey({ stage: "explore", number: 5 })]);
  const { candidates, excluded } = buildCandidates(
    { implementIssues: [{ number: 5, labels: [] }], exploreIssues: [{ number: 5, labels: [] }] },
    attempted,
  );
  assert.deepEqual(order(candidates), ["implement#5"]);
  assert.equal(excluded[0]?.reason, "already attempted this run");
});

test("pickNext: first runnable wins; blocked issues are skipped; review is never blocker-checked", () => {
  const { candidates } = buildCandidates({
    reviewPrs: [{ number: 50, isDraft: true }],
    implementIssues: [{ number: 10, labels: [] }],
  });
  const asked: number[] = [];
  const { pick } = pickNext(candidates, (c) => (asked.push(c.number), 9));
  assert.equal(`${pick?.stage}#${pick?.number}`, "review#50");
  assert.deepEqual(asked, []); // review picked without any blocker lookup
});

test("pickNext: blocked implement falls through to explore; nothing runnable → null", () => {
  const { candidates } = buildCandidates({
    implementIssues: [{ number: 10, labels: [] }],
    exploreIssues: [{ number: 11, labels: [] }],
  });
  const r1 = pickNext(candidates, (c) => (c.number === 10 ? 2 : 0));
  assert.equal(`${r1.pick?.stage}#${r1.pick?.number}`, "explore#11");
  assert.equal(r1.skipped[0]?.reason, "blocked by 2 open issue(s)");
  const r2 = pickNext(candidates, () => 1);
  assert.equal(r2.pick, null);
  assert.equal(r2.skipped.length, 2);
  assert.equal(pickNext([], never).pick, null);
});

test("heartbeat reports per-stage counts", () => {
  const { candidates } = buildCandidates({
    reviewPrs: [{ number: 1, isDraft: true }],
    exploreIssues: [
      { number: 2, labels: [] },
      { number: 3, labels: [] },
    ],
  });
  assert.equal(heartbeat(candidates), "1 PRs to review · 0 to implement · 2 to explore");
  assert.equal(heartbeat([]), "0 PRs to review · 0 to implement · 0 to explore");
});
