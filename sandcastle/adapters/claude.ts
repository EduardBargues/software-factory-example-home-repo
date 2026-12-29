import { z } from "zod";

export type ClaudeResult =
  | { kind: "answered"; output: string }
  | { kind: "failed"; reason: string };

const resultLine = z.union([
  z
    .object({ type: z.literal("result"), errors: z.array(z.string()).min(1) })
    .transform(({ errors }): ClaudeResult => ({ kind: "failed", reason: errors.join("; ") })),
  z
    .object({ type: z.literal("result"), is_error: z.boolean(), result: z.string() })
    .transform(
      ({ is_error, result }): ClaudeResult =>
        is_error ? { kind: "failed", reason: result } : { kind: "answered", output: result },
    ),
]);

export function claudeResultIn(line: string): ClaudeResult | undefined {
  try {
    return resultLine.safeParse(JSON.parse(line)).data;
  } catch {
    return undefined;
  }
}
