import { z } from "zod";

const gap = z.object({
  file: z.string(),
  line: z.number(),
  diff: z.string(),
  reached: z.boolean(),
});

const grading = z.discriminatedUnion("result", [
  z.object({
    result: z.literal("graded"),
    commit: z.string(),
    caught: z.number(),
    coverage: z.number().nullable(),
    gaps: z.array(gap),
  }),
  z.object({ result: z.literal("nothing-to-grade"), commit: z.string(), reason: z.string() }),
  z.object({ result: z.literal("skipped"), commit: z.string(), reason: z.string() }),
]);

export type Gap = z.infer<typeof gap>;

export type Grading = z.infer<typeof grading>;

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
