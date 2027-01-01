import { percentOf, scoreOf } from "./grading.ts";
import type { Gap, Graded, Grading, Score } from "./grading.ts";

export const MARKER = "<!-- test-gaps -->";

export type JudgedGap = Gap & { reason: string | undefined };

export type JudgedFile = {
  file: string;
  baseline: Score;
  score: Score;
  reason: string | undefined;
};

const MAX_LENGTH = 60_000;
const HOW_TO_ANSWER =
  "Close each one with a test, or give its reason under `**Left:**` in the PR body, " +
  "as `path:line` in backticks and then the reason.";
const HOW_TO_ANSWER_A_FILE =
  "Raise each file back with a test, or give its reason under `**Left:**` in the PR body, " +
  "as `path` in backticks and then the reason.";
const UNCHECKED =
  "Mutation baseline: not checked, the touched files have too many mutants to grade whole.";

const signed = (commit: string, ...blocks: string[]): string =>
  `${MARKER}\n${[...blocks, `<sub>Commit ${commit.slice(0, 7)}</sub>`].join("\n\n")}`;

const UNGRADED = {
  skipped: "Grading skipped",
  "nothing-to-grade": "Nothing to grade",
  "too-big": "Too big to grade",
} as const;

export const ungradedComment = ({ commit, result, reason }: Exclude<Grading, Graded>): string =>
  signed(commit, `**${UNGRADED[result]}:** ${reason}`);

export function gradedComment(grading: Graded, gaps: JudgedGap[], files: JudgedFile[]): string {
  const whole = commentWith(grading, gaps, files, diffOf);
  if (whole.length <= MAX_LENGTH) return whole;
  return commentWith(grading, gaps, files, () => "").slice(0, MAX_LENGTH);
}

function commentWith(
  grading: Graded,
  gaps: JudgedGap[],
  files: JudgedFile[],
  shown: (gap: Gap) => string,
): string {
  const unanswered = gaps.filter(({ reason }) => reason === undefined);
  const answered = gaps.filter(({ reason }) => reason !== undefined);
  const listed = [
    ...unanswered.map(
      (gap) =>
        `- ${placeOf(gap)} needs a test or a reason${gap.reached ? "" : " (no test runs it)"}${shown(gap)}`,
    ),
    ...answered.map((gap) => `- ${placeOf(gap)} ${gap.reason}`),
  ];
  const lowered = files.map(
    ({ file, baseline, score, reason }) =>
      `- \`${file}\` scores ${percentOf(score)}, below its baseline ${percentOf(baseline)}: ` +
      (reason ?? "add a test or give a reason"),
  );
  return signed(
    grading.commit,
    `**Tests graded: ${countOf(gaps.length, unanswered.length)}${loweredOf(files)}**`,
    ...(unanswered.length > 0 ? [HOW_TO_ANSWER] : []),
    ...listed,
    ...(files.some(({ reason }) => reason === undefined) ? [HOW_TO_ANSWER_A_FILE] : []),
    ...lowered,
    scoresOf(grading),
  );
}

function countOf(gaps: number, unanswered: number): string {
  if (gaps === 0) return "no gaps left";
  const left = `${gaps} ${gaps === 1 ? "gap" : "gaps"} left`;
  return `${left}, ${unanswered === 0 ? "all answered" : `${unanswered} unanswered`}`;
}

function loweredOf(files: JudgedFile[]): string {
  const unanswered = files.filter(({ reason }) => reason === undefined).length;
  if (unanswered === 0) return "";
  return `; ${unanswered} ${unanswered === 1 ? "file" : "files"} below the mutation baseline`;
}

const placeOf = ({ file, line }: Gap): string => `\`${file}:${line}\``;

function diffOf({ diff }: Gap): string {
  const lines = ["````diff", ...diff.split("\n"), "````"];
  return `\n\n${lines.map((line) => `  ${line}`).join("\n")}`;
}

function scoresOf(grading: Graded): string {
  const { caught, coverage, gaps, files } = grading;
  const total = caught + gaps.length;
  const score = files
    ? `Score of touched files: ${touchedScore(files)}`
    : `Score of changed lines: ${scoreOf(grading)}% (${caught} of ${total} mutants caught)`;
  const scores = [score, ...(files === null ? [UNCHECKED] : [])];
  if (coverage !== null) scores.push(`Coverage of changed lines: ${Math.floor(coverage)}%`);
  return scores.join("\n");
}

function touchedScore(files: Score[]): string {
  const caught = files.reduce((sum, file) => sum + file.caught, 0);
  const total = files.reduce((sum, file) => sum + file.total, 0);
  return percentOf({ caught, total }, " mutants caught");
}
