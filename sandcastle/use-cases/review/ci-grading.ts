import { z } from "zod";
import { GithubError } from "../../adapters/github/client.ts";
import { readGradingOf } from "../../adapters/github/gradings.ts";
import type { GradedCommit } from "../../adapters/github/gradings.ts";
import { parseJson } from "./report-core.ts";

const reason = z.string().regex(/\S/);

const gradingFile = z.discriminatedUnion("result", [
  z.object({
    result: z.literal("graded"),
    commit: z.string(),
    caught: z.number(),
    gaps: z.array(z.unknown()),
    files: z.array(z.object({ caught: z.number(), total: z.number() })).nullish(),
  }),
  z.object({ result: z.literal("nothing-to-grade"), commit: z.string() }),
  z.object({ result: z.literal("skipped"), commit: z.string(), reason }),
  z.object({ result: z.literal("too-big"), commit: z.string(), reason }),
]);

export type TestGrading =
  | { result: "graded"; score: number }
  | { result: "nothing-to-grade" }
  | { result: "skipped"; reason: string }
  | { result: "too-big"; reason: string };

const skipped = (why: string): TestGrading => ({ result: "skipped", reason: why });

export async function readCiGrading(
  { repo, commit }: GradedCommit,
  github: typeof fetch,
): Promise<TestGrading> {
  try {
    const found = await readGradingOf({ repo, commit }, github);
    if ("missing" in found) return skipped(found.missing);
    return gradingIn(found.text, commit);
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    return skipped(`GitHub couldn't be read: ${error.message}`);
  }
}

function gradingIn(text: string, commit: string): TestGrading {
  const { data: grading } = gradingFile.safeParse(parseJson(text).data);
  if (!grading) return skipped("the grading can't be read");
  if (grading.commit !== commit) return skipped("it graded another commit");
  if (grading.result === "nothing-to-grade") return { result: "nothing-to-grade" };
  if (grading.result === "skipped") return skipped(grading.reason);
  if (grading.result === "too-big") return { result: "too-big", reason: grading.reason };
  const { caught, gaps, files } = grading;
  const graded = files
    ? files.reduce(
        (sum, file) => ({ caught: sum.caught + file.caught, total: sum.total + file.total }),
        { caught: 0, total: 0 },
      )
    : { caught, total: caught + gaps.length };
  const score = graded.total === 0 ? 100 : Math.floor((graded.caught * 100) / graded.total);
  return { result: "graded", score };
}
