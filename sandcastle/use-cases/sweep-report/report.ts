import { z } from "zod";

const LOCATION = /^(.+):(\d+)(?:-(\d+))?$/;
const ADR_FILE = /^docs\/adr\/(?!.*\.\.\/)[A-Za-z0-9_.\-/]+\.md$/;
const LOCAL_PATH =
  /(?:^|[\s`'"(])(?:\/Users\/|\/home\/|\/private\/|\/var\/folders\/|~\/)|\.sandcastle\/worktrees/;
const TAG_START_RE = /<\/?[A-Za-z!]/;
const ESCAPE_OR_BACKTICKS_RE = /\\[\s\S]|`+/g;
const SHOWN_AS_CODE = ["location", "comment", "quote", "sketch"];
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
      quote: verbatim(2000, "The whole Rationale, every line, quoted in the PR body."),
    }),
    z.strictObject({ kind: z.literal("deleted") }),
  ])
  .describe(
    "Where the Rationale went, first fit wins: adr, code, pr (quoted in this PR body), deleted.",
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
  z.strictObject({ category: z.literal("Rationale"), location, comment, destination }),
  z.strictObject({ category: z.literal("Stale comment"), location, comment }),
  z.strictObject({ category: z.literal("Tautology"), location, comment }),
]);

const shape = z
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
        "Every comment in the check's inventory, one entry per comment, with its category. First match wins: Excuse > Rationale > Stale comment > Tautology. Every inventory line belongs to exactly one entry.",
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

type Place = { index: number; file: string; start: number; end: number };

const placesOf = ({ comments }: SweepReport): Place[] =>
  comments.map(({ location: written }, index) => {
    const [, file = "", start, end = start] = LOCATION.exec(written) ?? [];
    return { index, file, start: Number(start), end: Number(end) };
  });

function rangeErrors(places: Place[]): string[] {
  const backwards = places
    .filter(({ start, end }) => start < 1 || end < start)
    .map(
      ({ index }) =>
        `comments[${index}].location: a line range must start at 1 or later and not end before it starts`,
    );
  const inOrder = places.toSorted((a, b) => a.start - b.start);
  const overlapping = inOrder.flatMap((place, i) => {
    const previous = inOrder[i - 1];
    if (!previous || place.start > previous.end) return [];
    return [
      `comments[${place.index}].location: overlaps comments[${previous.index}]: every inventory line belongs to exactly one comment`,
    ];
  });
  return [...backwards, ...overlapping];
}

function issueErrors({ comments }: SweepReport): string[] {
  const firsts = new Map<number, { index: number; title: string; action: string }>();
  return comments.flatMap((swept, index) => {
    if (swept.category !== "Excuse") return [];
    const { number, title, action } = swept.issue;
    const first = firsts.get(number);
    if (!first) firsts.set(number, { index, title, action });
    if (!first || (first.title === title && first.action === action)) return [];
    return [
      `comments[${index}].issue: describes #${number} differently from comments[${first.index}]`,
    ];
  });
}

function inventoryErrors(
  { comments }: SweepReport,
  places: Place[],
  { sweptFile, commentLines }: Swept,
): string[] {
  const elsewhere = places
    .filter(({ file }) => file !== sweptFile)
    .map(
      ({ index }) =>
        `comments[${index}].location: ${comments[index]?.location} is not in the swept file ${sweptFile}`,
    );
  const covered = places.reduce((lines, { start, end }) => lines + end - start + 1, 0);
  if (covered === commentLines) return elsewhere;
  return [
    ...elsewhere,
    `comments: cover ${covered} lines, but the base baseline lists ${commentLines} comment lines in ${sweptFile}`,
  ];
}

function outsideCodeSpans(v: string): string {
  let kept = "";
  let from = 0;
  for (const m of v.matchAll(ESCAPE_OR_BACKTICKS_RE)) {
    if (m.index < from || m[0][0] !== "`") continue;
    const closer = new RegExp(`(?<!\`)${m[0]}(?!\`)`, "g");
    closer.lastIndex = m.index + m[0].length;
    const close = closer.exec(v);
    if (!close) continue;
    kept += `${v.slice(from, m.index)} `;
    from = close.index + m[0].length;
  }
  return kept + v.slice(from);
}

function leakErrors(value: unknown, localFolders: readonly string[], field = ""): string[] {
  if (typeof value === "string") {
    const isLocal =
      LOCAL_PATH.test(value) || localFolders.some((folder) => folder && value.includes(folder));
    return [
      ...(TAG_START_RE.test(outsideCodeSpans(value))
        ? [`${field}: HTML/tags are not allowed`]
        : []),
      ...(isLocal ? [`${field}: contains a local/absolute path`] : []),
    ];
  }
  if (Array.isArray(value)) {
    return value.flatMap((item, i) => leakErrors(item, localFolders, `${field}[${i}]`));
  }
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value)
    .filter(([name]) => !SHOWN_AS_CODE.includes(name))
    .flatMap(([name, item]) => leakErrors(item, localFolders, field ? `${field}.${name}` : name));
}

const fieldOf = (path: readonly PropertyKey[]): string =>
  path
    .map((key, i) => (typeof key === "number" ? `[${key}]` : `${i ? "." : ""}${String(key)}`))
    .join("") || "(report)";

function parsed(answer: string): { data: unknown } | { errors: string[] } {
  try {
    return { data: JSON.parse(answer) };
  } catch (error) {
    return { errors: [`the agent output is not valid JSON (${(error as Error).message})`] };
  }
}

export function checkReport(answer: string, swept: Swept): CheckedSweepReport {
  const json = parsed(answer);
  if ("errors" in json) return json;
  const { data: report, error } = shape.safeParse(json.data);
  if (error) {
    return { errors: error.issues.map(({ path, message }) => `${fieldOf(path)}: ${message}`) };
  }
  const places = placesOf(report);
  const inconsistencies = [...rangeErrors(places), ...issueErrors(report)];
  if (inconsistencies.length > 0) return { errors: inconsistencies };
  const errors = [
    ...inventoryErrors(report, places, swept),
    ...leakErrors(report, swept.localFolders),
  ];
  return errors.length > 0 ? { errors } : { report };
}

export const adrsNamedIn = ({ comments }: SweepReport): { field: string; adr: string }[] =>
  comments.flatMap((swept, index) =>
    swept.category === "Rationale" && swept.destination.kind === "adr"
      ? [{ field: `comments[${index}].destination.ref`, adr: swept.destination.ref }]
      : [],
  );
