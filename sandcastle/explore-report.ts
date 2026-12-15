// The explore report: the agent returns STRUCTURED DATA (one fenced ```json block), the runner
// validates it deterministically and RENDERS the comment itself from one fixed template.
//
// Why: asking the model for markdown and then cleaning it up failed repeatedly — narration glued
// onto the heading, sub-agent transcripts, host paths, a late "## Summary" after the verdict
// (grill-bot #81, #83). Here the agent never writes the comment, so its shape can't drift:
//   raw stdout ──► last ```json block ──► validate (schema below) ──► render ──► post + verdict label
//                                             └─ invalid → post NOTHING, apply no label, log errors
// Anything outside the JSON block (narration, sub-agent output) is ignored by construction.

import { bullets, inline, isObj, makeChecker, parseLastJsonBlock } from "./report-core.ts";
import type { CheckerOptions } from "./report-core.ts";

export const VERDICTS = ["easy-call", "needs-a-human", "blocked"] as const;
const LEVELS = ["small", "medium", "large"] as const;
const DOORS = ["one-way", "two-way"] as const;

export type Verdict = (typeof VERDICTS)[number];

export type ExploreReport = {
  request: string;
  where: { path: string; note: string }[];
  blast_radius: { level: (typeof LEVELS)[number]; note: string };
  door: { type: (typeof DOORS)[number]; note: string };
  size: { prs: number; note: string };
  readiness: { ready: boolean; gaps: string[] };
  risks: string[];
  verdict: { value: Verdict; reason: string };
};

export type ExploreResult =
  | { ok: true; comment: string; verdict: Verdict }
  | { ok: false; errors: string[] };

// Caps keep the comment a short report for the human gate — a transcript can't fit through them.
const MAX = { request: 500, note: 300, item: 300, where: 10, list: 5, prs: 5 };

/** The last fenced ```json block in the agent's stdout, parsed — or an error. */
export const parseReportJson = parseLastJsonBlock;

/** Validate the report object. Returns a list of human-readable errors ([] = valid). */
export function validateReport(r: unknown, opts: CheckerOptions = {}): string[] {
  if (!isObj(r)) return ["the report must be a JSON object"];
  const c = makeChecker(opts);
  c.known(r, ["request", "where", "blast_radius", "door", "size", "readiness", "risks", "verdict"]);
  c.str("request", r.request, MAX.request);
  c.list("where", r.where, 1, MAX.where, (p, w) =>
    c.obj(p, w, (o) => {
      c.path(`${p}.path`, o.path);
      c.str(`${p}.note`, o.note, MAX.note);
    }),
  );
  c.obj("blast_radius", r.blast_radius, (o) => {
    c.oneOf("blast_radius.level", o.level, LEVELS);
    c.str("blast_radius.note", o.note, MAX.note);
  });
  c.obj("door", r.door, (o) => {
    c.oneOf("door.type", o.type, DOORS);
    c.str("door.note", o.note, MAX.note);
  });
  c.obj("size", r.size, (o) => {
    if (typeof o.prs !== "number" || !Number.isInteger(o.prs) || o.prs < 1 || o.prs > MAX.prs)
      c.errors.push(`size.prs: integer 1–${MAX.prs}`);
    c.str("size.note", o.note, MAX.note);
  });
  c.obj("readiness", r.readiness, (o) => {
    c.bool("readiness.ready", o.ready);
    c.list("readiness.gaps", o.gaps, 0, MAX.list, (p, g) => c.str(p, g, MAX.item));
    if (o.ready === false && Array.isArray(o.gaps) && o.gaps.length === 0) {
      c.errors.push("readiness.gaps: a not-ready ticket must name at least one gap");
    }
  });
  c.list("risks", r.risks, 0, MAX.list, (p, x) => c.str(p, x, MAX.item));
  c.obj("verdict", r.verdict, (o) => {
    c.oneOf("verdict.value", o.value, VERDICTS);
    c.str("verdict.reason", o.reason, MAX.note);
  });
  if (
    isObj(r.verdict) &&
    r.verdict.value === "easy-call" &&
    isObj(r.readiness) &&
    r.readiness.ready === false
  ) {
    c.errors.push("verdict.value: easy-call contradicts readiness.ready=false");
  }
  return c.errors;
}

/** Render a VALID report into the one fixed comment template. */
export function renderReport(r: ExploreReport): string {
  return [
    "## Request",
    inline(r.request),
    "",
    "## Where",
    r.where.map((w) => `- \`${w.path}\` — ${inline(w.note)}`).join("\n"),
    "",
    "## Blast radius",
    `**${r.blast_radius.level}** — ${inline(r.blast_radius.note)}`,
    "",
    "## Door",
    `**${r.door.type}** — ${inline(r.door.note)}`,
    "",
    "## Size",
    `**${r.size.prs} PR${r.size.prs === 1 ? "" : "s"}** — ${inline(r.size.note)}`,
    "",
    "## Readiness",
    r.readiness.ready ? "**Ready**" : "**Not ready**",
    ...(r.readiness.gaps.length ? [bullets(r.readiness.gaps)] : []),
    "",
    "## Risks / open questions",
    bullets(r.risks),
    "",
    `VERDICT: ${r.verdict.value} — ${inline(r.verdict.reason)}`,
  ].join("\n");
}

/**
 * Agent stdout → { ok: true, comment, verdict } or { ok: false, errors }. Pure and deterministic.
 */
export function buildExploreReport(raw: unknown, opts: CheckerOptions = {}): ExploreResult {
  const parsed = parseLastJsonBlock(raw);
  if (parsed.error) return { ok: false, errors: [parsed.error] };
  const errors = validateReport(parsed.data, opts);
  if (errors.length) return { ok: false, errors };
  const report = parsed.data as ExploreReport;
  return { ok: true, comment: renderReport(report), verdict: report.verdict.value };
}
