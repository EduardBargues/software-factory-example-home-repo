import { readFileSync } from "node:fs";
import { z } from "zod";
import { messageOf } from "./errors.ts";
import { repoPath, zodErrors } from "./report-core.ts";
import { REPO } from "./request.ts";
import type { StagedRetroCycle } from "./stage.ts";

const issueNumber = z.number().int().positive();

const VERDICTS = ["easy-call", "needs-a-human", "blocked", "already-built"] as const;

const line = (max: number) => z.string().max(max).regex(/\S/, "required non-empty string");

const exploreReportShape = z.strictObject({
  request: line(500),
  where: z
    .array(z.strictObject({ path: repoPath, note: line(300) }))
    .min(1)
    .max(10),
  blast_radius: z.strictObject({ level: z.enum(["small", "medium", "large"]), note: line(300) }),
  door: z.strictObject({ type: z.enum(["two-way", "one-way"]), note: line(300) }),
  size: z.strictObject({ prs: z.int().min(1).max(5), note: line(300) }),
  readiness: z.strictObject({ ready: z.boolean(), gaps: z.array(line(300)).max(5) }),
  risks: z.array(line(300)).max(5),
  duplicates: z.array(z.strictObject({ ticket: z.string(), reason: line(300) })).max(5),
  built: z.array(z.strictObject({ path: repoPath, note: line(300) })).max(5),
  verdict: z.strictObject({ value: z.enum(VERDICTS), reason: line(300) }),
});

export type ExploreReport = z.infer<typeof exploreReportShape>;

const originShape = z.discriminatedUnion("kind", [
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
]);

const cycleShape: z.ZodType<StagedRetroCycle> = z.object({
  repo: z.string().regex(REPO, "must be owner/name"),
  ticket: z.object({ number: issueNumber, title: z.string() }),
  origin: originShape,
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

export function textOf(name: "cycle" | "report" | "explore report", path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch (error) {
    throw new UnusableFile(`can't read the ${name} file: ${messageOf(error)}`);
  }
}

function parsedFile<T>(name: "cycle" | "explore report", path: string, shape: z.ZodType<T>): T {
  const text = textOf(name, path);
  const malformed = (reason: string): UnusableFile =>
    new UnusableFile(`the ${name} file is malformed: ${reason}`);
  let answer: unknown;
  try {
    answer = JSON.parse(text);
  } catch (error) {
    throw malformed(messageOf(error));
  }
  const { data, error } = shape.safeParse(answer);
  if (error) throw malformed(zodErrors(error).join("; "));
  return data;
}

export const cycleIn = (path: string): StagedRetroCycle => parsedFile("cycle", path, cycleShape);

export const exploreReportIn = (path: string): ExploreReport =>
  parsedFile("explore report", path, exploreReportShape);
