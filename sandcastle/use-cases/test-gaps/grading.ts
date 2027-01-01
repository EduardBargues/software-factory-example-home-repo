import { z } from "zod";

export const BASELINE = { branch: "mutation-baseline", path: "mutation-baseline.json" };

const gap = z.object({
  file: z.string(),
  line: z.number(),
  diff: z.string(),
  reached: z.boolean(),
});

const reason = z.string().regex(/\S/);

const score = z.object({ caught: z.number(), total: z.number() });

const fileGrade = score.extend({ file: z.string() });

const grading = z.discriminatedUnion("result", [
  z.object({
    result: z.literal("graded"),
    commit: z.string(),
    caught: z.number(),
    coverage: z.number().nullable(),
    gaps: z.array(gap),
    files: z.array(fileGrade).nullable().optional(),
  }),
  z.object({ result: z.literal("nothing-to-grade"), commit: z.string(), reason }),
  z.object({ result: z.literal("skipped"), commit: z.string(), reason }),
  z.object({ result: z.literal("too-big"), commit: z.string(), reason }),
]);

export type Gap = z.infer<typeof gap>;

export type Score = z.infer<typeof score>;

export type FileGrade = z.infer<typeof fileGrade>;

const baselineFile = z.object({ files: z.record(z.string(), score) });

export const baselineIn = (text: string): Record<string, Score> | null =>
  baselineFile.safeParse(parsedJson(text)).data?.files ?? null;

export type Grading = z.infer<typeof grading>;

export type Graded = Extract<Grading, { result: "graded" }>;

export const scoreOf = ({ caught, gaps }: Graded): number =>
  Math.floor((caught * 100) / (caught + gaps.length));

export const percentOf = ({ caught, total }: Score, of = ""): string =>
  `${total === 0 ? 100 : Math.floor((caught * 100) / total)}% (${caught} of ${total}${of})`;

export function gradingOf(commit: string, text: string | null): Grading {
  const skipped = (reason: string): Grading => ({ result: "skipped", commit, reason });
  if (text === null) return skipped("the grading left no result");
  const read = grading.safeParse(parsedJson(text));
  if (!read.success) return skipped("the grading can't be read");
  return read.data.commit === commit ? read.data : skipped("it graded another commit");
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
