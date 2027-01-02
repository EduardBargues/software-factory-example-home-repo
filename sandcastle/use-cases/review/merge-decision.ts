import type { TestGrading } from "./ci-grading.ts";
import type { ReviewVerdict } from "./report.ts";

export type Door = { type: "two-way" } | { type: "one-way"; approved: boolean };

export const BLAST_RADII = ["small", "medium", "large"] as const;

export type BlastRadius = (typeof BLAST_RADII)[number];

export type RequiredChecks = "passed" | "failed" | "pending";

export type MergeInputs = {
  verdict: ReviewVerdict;
  door: Door;
  blastRadius: BlastRadius | null;
  protectedPaths: readonly string[];
  grading: TestGrading;
  checks: RequiredChecks;
};

export type MergeDecision = { merge: boolean; reason: string };

export const CHECKS_WAIT_MINUTES = 30;

export const CHECK_FAILED = "a required check failed";

export type BeforeCi = Pick<MergeInputs, "verdict" | "door" | "blastRadius" | "protectedPaths">;

export function blockBeforeCi({
  verdict,
  door,
  blastRadius,
  protectedPaths,
}: BeforeCi): string | null {
  if (verdict === "changes-required") return "review requires changes";
  if (door.type === "one-way" && !door.approved) {
    return "it holds a one-way door no human approved before the build, so a human decides";
  }
  if (blastRadius === null) return "explore didn't class its blast radius, so a human merges";
  if (blastRadius !== "small") return `its blast radius is ${blastRadius}, so a human merges`;
  if (protectedPaths.length > 0) {
    return `it touches protected paths, which a human merges: ${protectedPaths.join(", ")}`;
  }
  return null;
}

function blockByCi({ grading, checks }: MergeInputs): string | null {
  if (grading.result === "skipped" || grading.result === "too-big") {
    return `its tests weren't graded: ${grading.reason}`;
  }
  if (checks === "failed") return CHECK_FAILED;
  if (checks !== "passed") {
    return `the required checks didn't finish in ${CHECKS_WAIT_MINUTES} minutes, so a human merges`;
  }
  return null;
}

function mergedBecause({ door, grading }: MergeInputs): string {
  if (door.type === "one-way") {
    return "every condition is met, and its one-way door was approved before the build";
  }
  if (grading.result === "nothing-to-grade") return "every condition is met, with nothing to grade";
  return "every condition is met";
}

export function decideMerge(inputs: MergeInputs): MergeDecision {
  const block = blockBeforeCi(inputs) ?? blockByCi(inputs);
  return block ? { merge: false, reason: block } : { merge: true, reason: mergedBecause(inputs) };
}
