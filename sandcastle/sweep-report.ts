import { z } from "zod";
import { inline, leakErrors, parseJson, repoPath, text, zodErrors } from "./report-core.ts";
import type { CheckerOptions } from "./report-core.ts";

export const CATEGORIES = ["Excuse", "Rationale", "Stale comment", "Tautology"] as const;

const VERBATIM = ["comment", "quote", "sketch"] as const;

const LOCATION_RE = /^(?!\/)(?!~)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9_.\-/]+:\d+(?:-\d+)?$/;

const verbatim = (max: number, description: string) =>
  z
    .string()
    .max(max)
    .regex(/\S/, "required non-empty string")
    .describe(`${description} Copied as is; the PR renders it as code.`);

const location = z
  .string()
  .regex(LOCATION_RE, "must be the swept file with a line or range, like src/x.py:10-12")
  .describe(
    "The comment's old location at the base commit: the swept file's repo-relative path and its line or line range, like src/x.py:10-12. Consecutive lines that carry one thought form one comment.",
  );

const comment = verbatim(300, "The comment's first line, without the comment marker.");

const destination = z
  .discriminatedUnion("kind", [
    z.strictObject({
      kind: z.literal("adr"),
      ref: repoPath.describe("The ADR file drafted in this PR or already recording it."),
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

const count = (description: string) => z.int().min(0).describe(description);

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
    lines_shed: z
      .strictObject({
        deleted: count("Lines deleted from the swept file (git diff --numstat against the base)."),
        added: count("Lines added to the swept file (git diff --numstat against the base)."),
        adr_added: count("Lines added under docs/adr/ in this PR."),
      })
      .describe("The diff counts the runner checks against the branch."),
  })
  .describe(
    "The sweep report. The Lint rule ratchet validates it and renders the PR body from it; text outside it never reaches the PR.",
  );

type Range = { start: number; end: number };

function rangeOf(loc: string): Range {
  const [a = "0", b] = (loc.slice(loc.lastIndexOf(":") + 1) || "0").split("-");
  return { start: Number(a), end: Number(b ?? a) };
}

const pathOf = (loc: string): string => loc.slice(0, loc.lastIndexOf(":"));

export const sweepReportSchema = shape.superRefine((r, ctx) => {
  const ranges = r.comments.map((c, i) => ({ i, ...rangeOf(c.location) }));
  for (const x of ranges) {
    if (x.start < 1 || x.end < x.start) {
      ctx.addIssue({
        code: "custom",
        path: ["comments", x.i, "location"],
        message: "a line range must start at 1 or later and not end before it starts",
      });
    }
  }
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  for (let k = 1; k < sorted.length; k++) {
    const prev = sorted[k - 1]!;
    const cur = sorted[k]!;
    if (cur.start <= prev.end) {
      ctx.addIssue({
        code: "custom",
        path: ["comments", cur.i, "location"],
        message: `overlaps comments[${prev.i}]: every inventory line belongs to exactly one comment`,
      });
    }
  }
});

export type SweepReport = z.infer<typeof sweepReportSchema>;

export type SweepObserved = {
  path: string;
  baselineCount: number;
  deleted: number;
  added: number;
  adrAdded: number;
};

export type SweepOptions = CheckerOptions & { observed: SweepObserved };

export type SweepResult = { ok: true; body: string } | { ok: false; errors: string[] };

export const sweepJsonSchema = JSON.stringify(shape.toJSONSchema({ target: "draft-07" }));

function observedErrors(r: SweepReport, o: SweepObserved): string[] {
  const errors = r.comments.flatMap((c, i) =>
    pathOf(c.location) === o.path
      ? []
      : [`comments[${i}].location: ${c.location} is not in the swept file ${o.path}`],
  );
  const covered = r.comments.reduce((n, c) => {
    const { start, end } = rangeOf(c.location);
    return n + end - start + 1;
  }, 0);
  if (covered !== o.baselineCount) {
    errors.push(
      `comments: cover ${covered} lines, but the base baseline lists ${o.baselineCount} comment lines in ${o.path}`,
    );
  }
  const counts: [keyof SweepReport["lines_shed"], number][] = [
    ["deleted", o.deleted],
    ["added", o.added],
    ["adr_added", o.adrAdded],
  ];
  for (const [k, seen] of counts) {
    if (r.lines_shed[k] !== seen) {
      errors.push(`lines_shed.${k}: reports ${r.lines_shed[k]}, but the branch shows ${seen}`);
    }
  }
  return errors;
}

function fence(s: string, lang: string): string {
  const longest = Math.max(0, ...[...s.matchAll(/`+/g)].map((m) => m[0].length));
  const f = "`".repeat(Math.max(3, longest + 1));
  return `${f}${lang}\n${s.replace(/\n+$/, "")}\n${f}`;
}

function code(s: string): string {
  const one = s.replace(/\s+/g, " ").trim().replace(/\|/g, "\\|");
  const longest = Math.max(0, ...[...one.matchAll(/`+/g)].map((m) => m[0].length));
  const f = "`".repeat(longest + 1);
  return longest ? `${f} ${one} ${f}` : `${f}${one}${f}`;
}

const cell = (s: string): string => inline(s).replace(/\|/g, "\\|");

type Entry = SweepReport["comments"][number];
type RationaleEntry = Extract<Entry, { category: "Rationale" }>;
type ExcuseEntry = Extract<Entry, { category: "Excuse" }>;

function destinationCell(d: RationaleEntry["destination"]): string {
  switch (d.kind) {
    case "adr":
      return `\`${d.ref}\``;
    case "code":
      return cell(d.ref);
    case "pr":
      return "this PR";
    case "deleted":
      return "deleted";
  }
}

function rationaleSection(rs: RationaleEntry[]): string[] {
  if (!rs.length) return [];
  const quotes = rs.flatMap((r) =>
    r.destination.kind === "pr"
      ? ["", `\`${r.location}\`:`, "", fence(r.destination.quote, "text")]
      : [],
  );
  return [
    "",
    "## Rationale moved",
    "",
    "| Old location | Destination |",
    "|---|---|",
    ...rs.map((r) => `| \`${r.location}\` | ${destinationCell(r.destination)} |`),
    ...quotes,
  ];
}

function excuseSection(es: ExcuseEntry[]): string[] {
  if (!es.length) return [];
  const byIssue = new Map<number, ExcuseEntry[]>();
  for (const e of es) byIssue.set(e.issue.number, [...(byIssue.get(e.issue.number) ?? []), e]);
  return [
    "",
    "## Excuses",
    "",
    ...[...byIssue.entries()].map(([n, group]) => {
      const first = group[0]!.issue;
      const where = group.map((e) => `\`${e.location}\``).join(", ");
      return `- #${n} "${inline(first.title)}": ${first.action}, with locations ${where}`;
    }),
  ];
}

export function renderSweepReport(r: SweepReport, path: string): string {
  const { deleted, added, adr_added } = r.lines_shed;
  const rationales = r.comments.filter((c): c is RationaleEntry => c.category === "Rationale");
  const excuses = r.comments.filter((c): c is ExcuseEntry => c.category === "Excuse");
  return [
    "## Summary",
    "",
    inline(r.summary),
    "",
    fence(r.sketch, "diff"),
    "",
    "## Evidence",
    "",
    `- **Before:** ${inline(r.evidence.before)}`,
    `  **After:** ${inline(r.evidence.after)}`,
    "",
    "## Merge Danger",
    "",
    `**Door:** ${r.merge_danger.door}`,
    "",
    `**Blast Radius:** ${inline(r.merge_danger.blast_radius)}`,
    "",
    inline(r.merge_danger.note),
    "",
    "## Classification",
    "",
    "| Old location | Comment | Category |",
    "|---|---|---|",
    ...r.comments.map((c) => `| \`${c.location}\` | ${code(c.comment)} | ${c.category} |`),
    ...rationaleSection(rationales),
    ...excuseSection(excuses),
    "",
    "## Lines shed",
    "",
    `\`${path}\`: ${deleted - added} lines shed (${deleted} deleted, ${added} added). ADR lines added: ${adr_added}.`,
  ].join("\n");
}

export function buildSweepReport(stdout: string, { observed, ...opts }: SweepOptions): SweepResult {
  const parsed = parseJson(stdout);
  if (parsed.error) return { ok: false, errors: [parsed.error] };
  const checked = sweepReportSchema.safeParse(parsed.data);
  if (!checked.success) return { ok: false, errors: zodErrors(checked.error) };
  const errors = [
    ...observedErrors(checked.data, observed),
    ...leakErrors(checked.data, { ...opts, verbatim: VERBATIM }),
  ];
  if (errors.length) return { ok: false, errors };
  return { ok: true, body: renderSweepReport(checked.data, observed.path) };
}

export type Git = (args: string[]) => string;

function numstat(git: Git, base: string, pathspec: string): { added: number; deleted: number } {
  return git(["diff", "--numstat", base, "HEAD", "--", pathspec])
    .split("\n")
    .filter((l) => l.trim())
    .reduce(
      (n, l) => {
        const [a = "0", d = "0"] = l.split("\t");
        return { added: n.added + (Number(a) || 0), deleted: n.deleted + (Number(d) || 0) };
      },
      { added: 0, deleted: 0 },
    );
}

export function observeSweep(git: Git, path: string, base: string): SweepObserved {
  const baseline: unknown = JSON.parse(git(["show", `${base}:.comment-baseline.json`]));
  const files =
    baseline && typeof baseline === "object" && "files" in baseline ? baseline.files : {};
  const raw = files && typeof files === "object" ? (files as Record<string, unknown>)[path] : 0;
  const swept = numstat(git, base, path);
  return {
    path,
    baselineCount: typeof raw === "number" ? raw : 0,
    deleted: swept.deleted,
    added: swept.added,
    adrAdded: numstat(git, base, "docs/adr").added,
  };
}
