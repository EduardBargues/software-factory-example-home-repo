import { z } from "zod";

export const LOCATION = /^(.+):(\d+)(?:-(\d+))?$/;
const ADR_FILE = /^docs\/adr\/(?!.*\.\.\/)[A-Za-z0-9_.\-/]+\.md$/;
const LINE = "One plain line: no markdown headings, no HTML, no absolute or ~ paths.";

const text = (max: number, description: string) =>
  z.string().max(max).regex(/\S/, "required non-empty string").describe(`${description} ${LINE}`);

const adrFile = z
  .string()
  .regex(ADR_FILE, "must be an ADR file like docs/adr/0001-one-decision.md");

const verbatim = (max: number, description: string) =>
  z
    .string()
    .max(max)
    .regex(/\S/, "required non-empty string")
    .describe(`${description} Copied as is; the PR renders it as code.`);

const location = z
  .string()
  .regex(LOCATION, "must be the swept file with a line or range, like src/x.py:10-12")
  .describe(
    "The comment's old location at the base commit: the swept file's repo-relative path and its line or line range, like src/x.py:10-12. Consecutive lines that carry one thought form one comment.",
  );

const comment = verbatim(300, "The comment's first line, without the comment marker.");

const destination = z
  .discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("adr"),
      ref: adrFile.describe("The ADR file drafted in this PR or already recording it."),
    }),
    z.strictObject({
      kind: z.literal("code"),
      ref: text(300, "The name, type, test or agent-facing doc that now says it."),
    }),
    z.strictObject({
      kind: z.literal("pr"),
      quote: verbatim(2000, "The whole Decision record, every line, quoted in the PR body."),
    }),
    z.strictObject({ kind: z.literal("deleted") }),
  ])
  .describe(
    "Where the Decision record went, first fit wins: adr, code, pr (quoted in this PR body), deleted.",
  );

const issue = z
  .strictObject({
    number: z.int().min(1).describe("The tech-debt issue in this repo."),
    title: text(200, "The issue's title."),
    action: z
      .enum(["filed", "extended"])
      .describe("filed: you opened it. extended: you commented the new locations on it."),
  })
  .describe("The tech-debt issue that tracks the excused hack.");

const entry = z.discriminatedUnion("category", [
  z.strictObject({ category: z.literal("Excuse"), location, comment, issue }),
  z.strictObject({ category: z.literal("Decision record"), location, comment, destination }),
  z.strictObject({ category: z.literal("Stale comment"), location, comment }),
  z.strictObject({ category: z.literal("Tautology"), location, comment }),
]);

export const shape = z
  .strictObject({
    summary: text(500, "What the sweep did to the file, in one or two sentences."),
    sketch: verbatim(
      4000,
      "A diff sketch of the change: the swept file's removed comment lines and the baseline entry, in unified-diff style.",
    ),
    evidence: z
      .strictObject({
        before: text(300, "The check-comments failure with the file's entry removed."),
        after: text(300, "The hooks and tests that pass after the sweep."),
      })
      .describe("Before and after, from the runs you made."),
    merge_danger: z
      .strictObject({
        door: z.enum(["two-way", "one-way"]),
        blast_radius: text(100, "One or two words."),
        note: text(300, "Why the behaviour is unchanged, or what could break."),
      })
      .describe("Whether the change is reversible and how far it reaches."),
    comments: z
      .array(entry)
      .min(1)
      .max(200)
      .describe(
        "Every comment in the check's inventory, one entry per comment, with its category. First match wins: Excuse > Decision record > Stale comment > Tautology. Every inventory line belongs to exactly one entry.",
      ),
  })
  .describe(
    "The sweep report. The Lint rule ratchet validates it and renders the PR body from it; text outside it never reaches the PR.",
  );

export type SweepReport = z.infer<typeof shape>;

export type SweptComment = SweepReport["comments"][number];

export type Swept = {
  sweptFile: string;
  commentLines: number;
  localFolders: readonly string[];
};

export type CheckedSweepReport = { report: SweepReport } | { errors: string[] };

export const sweepJsonSchema = JSON.stringify(shape.toJSONSchema({ target: "draft-07" }));
