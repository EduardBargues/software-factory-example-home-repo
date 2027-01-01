import { readFileSync } from "node:fs";
import { z } from "zod";
import { messageOf } from "./errors.ts";
import { zodErrors } from "./report-core.ts";
import { REPO } from "./request.ts";
import type { StagedRetroCycle } from "./stage.ts";

const issueNumber = z.number().int().positive();

const cycleShape: z.ZodType<StagedRetroCycle> = z.object({
  repo: z.string().regex(REPO, "must be owner/name"),
  ticket: z.object({ number: issueNumber, title: z.string() }),
  origin: z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("pr"),
      pr: z.object({
        number: issueNumber,
        title: z.string(),
        url: z.string(),
        outcome: z.enum(["merged", "closed"]),
      }),
      prDiff: z.enum(["staged", "too-large"]),
    }),
    z.object({
      kind: z.literal("explore"),
      verdict: z.enum(["needs-a-human", "blocked"]),
      reason: z.string(),
      runUrl: z.string(),
    }),
  ]),
  keptCloudRuns: z.array(
    z.object({ artifactName: z.string(), workflowRunUrl: z.string(), artifactUrl: z.string() }),
  ),
  localRunSummaryFiles: z.array(z.string()),
  missingRuns: z.array(
    z.object({
      task: z.enum(["explore", "implement", "review"]),
      reason: z.enum(["none-kept", "expired", "still-running"]),
    }),
  ),
});

export class UnusableFile extends Error {}

export function textOf(name: "cycle" | "report", path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    throw new UnusableFile(`can't read the ${name} file: ${messageOf(error)}`);
  }
}

export function cycleIn(path: string): StagedRetroCycle {
  const text = textOf("cycle", path);
  const malformed = (reason: string): UnusableFile =>
    new UnusableFile(`the cycle file is malformed: ${reason}`);
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch (error) {
    throw malformed(messageOf(error));
  }
  const { data, error } = cycleShape.safeParse(answer);
  if (error) throw malformed(zodErrors(error).join("; "));
  return data;
}
