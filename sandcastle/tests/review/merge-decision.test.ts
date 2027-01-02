import assert from "node:assert/strict";
import { test } from "node:test";
import { decideMerge } from "../../interface.ts";
import type { MergeInputs } from "../../interface.ts";

const READY: MergeInputs = {
  verdict: "good-as-is",
  door: { type: "two-way" },
  blastRadius: "small",
  protectedPaths: [],
  grading: { result: "graded", score: 40 },
  checks: "passed",
};

const cases: { when: string; change: Partial<MergeInputs>; merge: boolean; reason: string }[] = [
  {
    when: "a two-way door that meets every condition",
    change: {},
    merge: true,
    reason: "every condition is met",
  },
  {
    when: "review fixed it",
    change: { verdict: "fixed" },
    merge: true,
    reason: "every condition is met",
  },
  {
    when: "there is nothing to grade",
    change: { grading: { result: "nothing-to-grade" } },
    merge: true,
    reason: "every condition is met, with nothing to grade",
  },
  {
    when: "its one-way door was approved",
    change: { door: { type: "one-way", approved: true } },
    merge: true,
    reason: "every condition is met, and its one-way door was approved before the build",
  },
  {
    when: "review requires changes",
    change: { verdict: "changes-required" },
    merge: false,
    reason: "review requires changes",
  },
  {
    when: "its one-way door wasn't approved",
    change: { door: { type: "one-way", approved: false } },
    merge: false,
    reason: "it holds a one-way door no human approved before the build, so a human decides",
  },
  {
    when: "its blast radius is medium",
    change: { blastRadius: "medium" },
    merge: false,
    reason: "its blast radius is medium, so a human merges",
  },
  {
    when: "its blast radius is large",
    change: { blastRadius: "large" },
    merge: false,
    reason: "its blast radius is large, so a human merges",
  },
  {
    when: "explore didn't class its blast radius",
    change: { blastRadius: null },
    merge: false,
    reason: "explore didn't class its blast radius, so a human merges",
  },
  {
    when: "an approved one-way door has a medium blast radius",
    change: { door: { type: "one-way", approved: true }, blastRadius: "medium" },
    merge: false,
    reason: "its blast radius is medium, so a human merges",
  },
  {
    when: "an approved one-way door has a large blast radius",
    change: { door: { type: "one-way", approved: true }, blastRadius: "large" },
    merge: false,
    reason: "its blast radius is large, so a human merges",
  },
  {
    when: "an unapproved door has a large blast radius",
    change: { door: { type: "one-way", approved: false }, blastRadius: "large" },
    merge: false,
    reason: "it holds a one-way door no human approved before the build, so a human decides",
  },
  {
    when: "a large blast radius touches protected paths",
    change: { blastRadius: "large", protectedPaths: [".github/x.yml"] },
    merge: false,
    reason: "its blast radius is large, so a human merges",
  },
  {
    when: "it touches protected paths",
    change: { protectedPaths: [".github/workflows/ci.yml", ".pre-commit-config.yaml"] },
    merge: false,
    reason:
      "it touches protected paths, which a human merges: .github/workflows/ci.yml, .pre-commit-config.yaml",
  },
  {
    when: "its tests weren't graded",
    change: { grading: { result: "skipped", reason: "CI has no grading of this commit" } },
    merge: false,
    reason: "its tests weren't graded: CI has no grading of this commit",
  },
  {
    when: "it is too big to grade",
    change: { grading: { result: "too-big", reason: "it changes 900 lines" } },
    merge: false,
    reason: "its tests weren't graded: it changes 900 lines",
  },
  {
    when: "a required check failed",
    change: { checks: "failed" },
    merge: false,
    reason: "a required check failed",
  },
  {
    when: "the required checks are still pending",
    change: { checks: "pending" },
    merge: false,
    reason: "the required checks didn't finish in 30 minutes, so a human merges",
  },
  {
    when: "review requires changes on an unapproved door with failing checks",
    change: {
      verdict: "changes-required",
      door: { type: "one-way", approved: false },
      checks: "failed",
    },
    merge: false,
    reason: "review requires changes",
  },
  {
    when: "an unapproved door touches protected paths",
    change: { door: { type: "one-way", approved: false }, protectedPaths: [".github/x.yml"] },
    merge: false,
    reason: "it holds a one-way door no human approved before the build, so a human decides",
  },
  {
    when: "a protected path's PR is ungraded",
    change: { protectedPaths: [".gitleaks.toml"], grading: { result: "skipped", reason: "no" } },
    merge: false,
    reason: "it touches protected paths, which a human merges: .gitleaks.toml",
  },
  {
    when: "an ungraded PR has a failing check",
    change: { grading: { result: "skipped", reason: "CI hasn't finished" }, checks: "failed" },
    merge: false,
    reason: "its tests weren't graded: CI hasn't finished",
  },
  {
    when: "a low mutation score",
    change: { grading: { result: "graded", score: 0 } },
    merge: true,
    reason: "every condition is met",
  },
];

for (const { when, change, merge, reason } of cases) {
  test(`the merge decision when ${when}`, () => {
    assert.deepEqual(decideMerge({ ...READY, ...change }), { merge, reason });
  });
}
