import type { GapLocation, TestGapsCheck } from "./check.ts";
import type { JudgedFile, JudgedGap } from "./comment.ts";
import type { Gap } from "./grading.ts";
import type { Reason } from "./reasons.ts";

export const judged = (gaps: Gap[], reasons: Reason[]): JudgedGap[] =>
  gaps.map((gap) => ({
    ...gap,
    reason: reasons.find(
      ({ file, from, to, whole }) =>
        !whole && file === gap.file && from <= gap.line && gap.line <= to,
    )?.text,
  }));

export function verdictOn(gaps: JudgedGap[], files: JudgedFile[]): TestGapsCheck {
  if (gaps.length === 0 && files.length === 0) return { result: "passed", because: "no-gaps" };
  const unanswered = gaps
    .filter(({ reason }) => reason === undefined)
    .map(({ file, line }): [string, GapLocation] => [`${file}:${line}`, { file, line }]);
  const lowered = files
    .filter(({ reason }) => reason === undefined)
    .map(({ file, baseline, score }) => ({ file, baseline, score }));
  if (unanswered.length === 0 && lowered.length === 0) {
    return { result: "passed", because: "all-answered" };
  }
  return {
    result: "blocked",
    unanswered: [...new Map(unanswered).values()],
    ...(lowered.length > 0 ? { lowered } : {}),
  };
}
