// The explore report: the agent returns STRUCTURED DATA (one fenced ```json block), the runner
// validates it deterministically and RENDERS the comment itself from one fixed template.
//
// Why: asking the model for markdown and then cleaning it up failed repeatedly — narration glued
// onto the heading, sub-agent transcripts, host paths, a late "## Summary" after the verdict
// (grill-bot #81, #83). Here the agent never writes the comment, so its shape can't drift:
//   raw stdout ──► last ```json block ──► validate (schema below) ──► render ──► post + verdict label
//                                             └─ invalid → post NOTHING, apply no label, log errors
// Anything outside the JSON block (narration, sub-agent output) is ignored by construction.

export const VERDICTS = ["easy-call", "needs-a-human", "blocked"];
const LEVELS = ["small", "medium", "large"];
const DOORS = ["one-way", "two-way"];

// Caps keep the comment a short report for the human gate — a transcript can't fit through them.
const MAX = { request: 500, note: 300, item: 300, where: 10, list: 5, prs: 5 };

// A repo-relative path, optional :line or :start-end. No leading "/", "~", or "..".
const PATH_RE = /^(?!\/)(?!~)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9_.\-/]+(?::\d+(?:-\d+)?)?$/;
// Anything that would leak the developer's machine into a public comment.
const HOST_LEAK_RE = /(?:^|[\s`'"(])(?:\/Users\/|\/home\/|\/private\/|\/var\/folders\/|~\/)|\.sandcastle\/worktrees/;
const HTML_RE = /<\/?[A-Za-z!][^>]*>/;

/** The last fenced ```json block in the agent's stdout, parsed — or an error. */
export function parseReportJson(raw) {
  const blocks = [...String(raw ?? "").matchAll(/```json[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/g)];
  if (!blocks.length) return { error: "no ```json block in the agent output" };
  try {
    return { data: JSON.parse(blocks[blocks.length - 1][1]) };
  } catch (e) {
    return { error: `the last \`\`\`json block is not valid JSON (${e.message})` };
  }
}

/** Validate the report object. Returns a list of human-readable errors ([] = valid). */
export function validateReport(r, { repoRoot, home } = {}) {
  const errors = [];
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  if (!isObj(r)) return ["the report must be a JSON object"];

  const str = (path, v, max) => {
    if (typeof v !== "string" || !v.trim()) return errors.push(`${path}: required non-empty string`);
    if (v.length > max) errors.push(`${path}: ${v.length} chars, max ${max}`);
    if (HTML_RE.test(v)) errors.push(`${path}: HTML/tags are not allowed`);
    if (HOST_LEAK_RE.test(v)) errors.push(`${path}: contains a local/absolute path`);
    for (const p of [repoRoot, home].filter(Boolean)) {
      if (v.includes(p)) errors.push(`${path}: contains a local/absolute path`);
    }
  };
  const oneOf = (path, v, allowed) => {
    if (!allowed.includes(v)) errors.push(`${path}: must be one of ${allowed.join(" | ")}`);
  };
  const list = (path, v, min, max, each) => {
    if (!Array.isArray(v)) return errors.push(`${path}: required array`);
    if (v.length < min || v.length > max) errors.push(`${path}: ${v.length} items, allowed ${min}–${max}`);
    v.forEach((x, i) => each(`${path}[${i}]`, x));
  };
  const obj = (path, v, fn) => (isObj(v) ? fn(v) : errors.push(`${path}: required object`));

  const known = ["request", "where", "blast_radius", "door", "size", "readiness", "risks", "verdict"];
  for (const k of Object.keys(r)) if (!known.includes(k)) errors.push(`${k}: unknown field`);

  str("request", r.request, MAX.request);
  list("where", r.where, 1, MAX.where, (p, w) =>
    obj(p, w, (o) => {
      if (typeof o.path !== "string" || !PATH_RE.test(o.path)) {
        errors.push(`${p}.path: must be repo-relative like src/x.py or src/x.py:10-20`);
      }
      str(`${p}.note`, o.note, MAX.note);
    }),
  );
  obj("blast_radius", r.blast_radius, (o) => {
    oneOf("blast_radius.level", o.level, LEVELS);
    str("blast_radius.note", o.note, MAX.note);
  });
  obj("door", r.door, (o) => {
    oneOf("door.type", o.type, DOORS);
    str("door.note", o.note, MAX.note);
  });
  obj("size", r.size, (o) => {
    if (!Number.isInteger(o.prs) || o.prs < 1 || o.prs > MAX.prs) errors.push(`size.prs: integer 1–${MAX.prs}`);
    str("size.note", o.note, MAX.note);
  });
  obj("readiness", r.readiness, (o) => {
    if (typeof o.ready !== "boolean") errors.push("readiness.ready: required boolean");
    list("readiness.gaps", o.gaps, 0, MAX.list, (p, g) => str(p, g, MAX.item));
    if (o.ready === false && Array.isArray(o.gaps) && o.gaps.length === 0) {
      errors.push("readiness.gaps: a not-ready ticket must name at least one gap");
    }
  });
  list("risks", r.risks, 0, MAX.list, (p, x) => str(p, x, MAX.item));
  obj("verdict", r.verdict, (o) => {
    oneOf("verdict.value", o.value, VERDICTS);
    str("verdict.reason", o.reason, MAX.note);
  });
  if (r.verdict?.value === "easy-call" && r.readiness?.ready === false) {
    errors.push("verdict.value: easy-call contradicts readiness.ready=false");
  }
  return errors;
}

// One line, and an @mention can't notify anyone (zero-width space after "@").
const inline = (s) => s.replace(/\s+/g, " ").trim().replace(/@(?=[A-Za-z0-9-])/g, "@​");
const bullets = (items, none = "None.") => (items.length ? items.map((x) => `- ${inline(x)}`).join("\n") : none);

/** Render a VALID report into the one fixed comment template. */
export function renderReport(r) {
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
export function buildExploreReport(raw, opts = {}) {
  const parsed = parseReportJson(raw);
  if (parsed.error) return { ok: false, errors: [parsed.error] };
  const errors = validateReport(parsed.data, opts);
  if (errors.length) return { ok: false, errors };
  return { ok: true, comment: renderReport(parsed.data), verdict: parsed.data.verdict.value };
}
