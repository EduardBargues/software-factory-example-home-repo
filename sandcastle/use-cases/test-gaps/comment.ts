import { scoreOf } from "./grading.ts";
import type { Gap, Graded, Grading } from "./grading.ts";

export const MARKER = "<!-- test-gaps -->";

export type JudgedGap = Gap & { reason: string | undefined };

const MAX_LENGTH = 60_000;
const HOW_TO_ANSWER =
  "Close each one with a test, or give its reason under `**Left:**` in the PR body, " +
  "as `path:line` in backticks and then the reason.";

const signed = (commit: string, ...blocks: string[]): string =>
  `${MARKER}\n${[...blocks, `<sub>Commit ${commit.slice(0, 7)}</sub>`].join("\n\n")}`;

const UNGRADED = {
  skipped: "Grading skipped",
  "nothing-to-grade": "Nothing to grade",
  "too-big": "Too big to grade",
} as const;

export const ungradedComment = ({ commit, result, reason }: Exclude<Grading, Graded>): string =>
  signed(commit, `**${UNGRADED[result]}:** ${reason}`);

export function gradedComment(grading: Graded, gaps: JudgedGap[]): string {
  const whole = commentWith(grading, gaps, diffOf);
  if (whole.length <= MAX_LENGTH) return whole;
  return commentWith(grading, gaps, () => "").slice(0, MAX_LENGTH);
}

function commentWith(grading: Graded, gaps: JudgedGap[], shown: (gap: Gap) => string): string {
  const unanswered = gaps.filter(({ reason }) => reason === undefined);
  const answered = gaps.filter(({ reason }) => reason !== undefined);
  const listed = [
    ...unanswered.map(
      (gap) =>
        `- ${placeOf(gap)} needs a test or a reason${gap.reached ? "" : " (no test runs it)"}${shown(gap)}`,
    ),
    ...answered.map((gap) => `- ${placeOf(gap)} ${gap.reason}`),
  ];
  return signed(
    grading.commit,
    `**Tests graded: ${countOf(gaps.length, unanswered.length)}**`,
    ...(unanswered.length > 0 ? [HOW_TO_ANSWER] : []),
    ...listed,
    scoresOf(grading),
  );
}

function countOf(gaps: number, unanswered: number): string {
  if (gaps === 0) return "no gaps left";
  const left = `${gaps} ${gaps === 1 ? "gap" : "gaps"} left`;
  return `${left}, ${unanswered === 0 ? "all answered" : `${unanswered} unanswered`}`;
}

const placeOf = ({ file, line }: Gap): string => `\`${file}:${line}\``;

function diffOf({ diff }: Gap): string {
  const lines = ["````diff", ...diff.split("\n"), "````"];
  return `\n\n${lines.map((line) => `  ${line}`).join("\n")}`;
}

function scoresOf(grading: Graded): string {
  const { caught, coverage, gaps } = grading;
  const total = caught + gaps.length;
  const score = `Score of changed lines: ${scoreOf(grading)}% (${caught} of ${total} mutants caught)`;
  return coverage === null
    ? score
    : `${score}\nCoverage of changed lines: ${Math.floor(coverage)}%`;
}
