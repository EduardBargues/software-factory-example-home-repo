import { readFileOn } from "../../adapters/github/files.ts";
import type { JudgedFile, JudgedGap } from "./comment.ts";
import { BASELINE, baselineIn } from "./grading.ts";
import type { FileGrade, Score } from "./grading.ts";
import type { Reason } from "./reasons.ts";

export async function judgedFiles(
  repo: string,
  files: FileGrade[],
  gaps: JudgedGap[],
  reasons: Reason[],
  github: typeof fetch,
): Promise<JudgedFile[]> {
  const stored = await readFileOn({ repo, ...BASELINE }, github);
  const baseline = (stored && baselineIn(stored.text)) ?? {};
  return files.flatMap(({ file, caught, total }) => {
    const before = baseline[file];
    const answered = gaps.filter((gap) => gap.file === file && gap.reason !== undefined).length;
    const score = { caught, total: total - answered };
    if (!before || !isBelow(score, before)) return [];
    const reason = reasons.find((found) => found.whole && found.file === file)?.text;
    return [{ file, baseline: before, score, reason }];
  });
}

const shareOf = ({ caught, total }: Score): number => (total === 0 ? 1 : caught / total);

const isBelow = (score: Score, baseline: Score): boolean => shareOf(score) < shareOf(baseline);
