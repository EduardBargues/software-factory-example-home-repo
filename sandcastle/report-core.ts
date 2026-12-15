// Shared core of the runners' STRUCTURED report contracts (explore-report.ts, review-report.ts).
//
// The pattern: the agent ends with one fenced ```json block; the runner parses the LAST such block,
// validates it deterministically, and renders the posted comment itself from a fixed template.
// Anything outside the block (narration, sub-agent output) is ignored by construction, and an
// invalid report is never posted (each runner fails closed).

// Anything that would leak the developer's machine into a public comment.
const HOST_LEAK_RE =
  /(?:^|[\s`'"(])(?:\/Users\/|\/home\/|\/private\/|\/var\/folders\/|~\/)|\.sandcastle\/worktrees/;
const HTML_RE = /<\/?[A-Za-z!][^>]*>/;
// A repo-relative path, optional :line or :start-end. No leading "/", "~", or "..".
export const PATH_RE = /^(?!\/)(?!~)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9_.\-/]+(?::\d+(?:-\d+)?)?$/;

/** The last fenced ```json block in the agent's stdout, parsed — or an error. */
export type Parsed = { data: unknown; error?: undefined } | { data?: undefined; error: string };

export type CheckerOptions = { repoRoot?: string | undefined; home?: string | undefined };

export type Checker = {
  errors: string[];
  str(path: string, v: unknown, max: number): void;
  oneOf(path: string, v: unknown, allowed: readonly string[]): void;
  bool(path: string, v: unknown): void;
  path(path: string, v: unknown): void;
  list(
    path: string,
    v: unknown,
    min: number,
    max: number,
    each: (p: string, x: unknown) => void,
  ): void;
  obj(path: string, v: unknown, fn: (o: Record<string, unknown>) => void): void;
  known(r: Record<string, unknown>, fields: readonly string[]): void;
};

export function parseLastJsonBlock(raw: unknown): Parsed {
  const blocks = [...String(raw ?? "").matchAll(/```json[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/g)];
  if (!blocks.length) return { error: "no ```json block in the agent output" };
  try {
    return { data: JSON.parse(blocks.at(-1)?.[1] ?? "") as unknown };
  } catch (e) {
    return {
      error: `the last \`\`\`json block is not valid JSON (${e instanceof Error ? e.message : String(e)})`,
    };
  }
}

export const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

/**
 * A validator bound to one error list: str / oneOf / list / obj / path / bool / known.
 * `opts.repoRoot` / `opts.home` are rejected verbatim anywhere they appear.
 */
export function makeChecker({ repoRoot, home }: CheckerOptions = {}): Checker {
  const errors: string[] = [];
  const c: Checker = {
    errors,
    str(path, v, max) {
      if (typeof v !== "string" || !v.trim()) {
        errors.push(`${path}: required non-empty string`);
        return;
      }
      if (v.length > max) errors.push(`${path}: ${v.length} chars, max ${max}`);
      if (HTML_RE.test(v)) errors.push(`${path}: HTML/tags are not allowed`);
      if (HOST_LEAK_RE.test(v) || [repoRoot, home].some((p) => p && v.includes(p))) {
        errors.push(`${path}: contains a local/absolute path`);
      }
    },
    oneOf(path, v, allowed) {
      if (typeof v !== "string" || !allowed.includes(v))
        errors.push(`${path}: must be one of ${allowed.join(" | ")}`);
    },
    bool(path, v) {
      if (typeof v !== "boolean") errors.push(`${path}: required boolean`);
    },
    path(path, v) {
      if (typeof v !== "string" || !PATH_RE.test(v)) {
        errors.push(`${path}: must be repo-relative like src/x.py or src/x.py:10-20`);
      }
    },
    list(path, v, min, max, each) {
      if (!Array.isArray(v)) {
        errors.push(`${path}: required array`);
        return;
      }
      if (v.length < min || v.length > max)
        errors.push(`${path}: ${v.length} items, allowed ${min}–${max}`);
      v.forEach((x: unknown, i) => each(`${path}[${i}]`, x));
    },
    obj(path, v, fn) {
      if (isObj(v)) fn(v);
      else errors.push(`${path}: required object`);
    },
    known(r, fields) {
      for (const k of Object.keys(r)) if (!fields.includes(k)) errors.push(`${k}: unknown field`);
    },
  };
  return c;
}

// One line, and an @mention can't notify anyone (zero-width space after "@").
export const inline = (s: string): string =>
  s
    .replace(/\s+/g, " ")
    .trim()
    .replace(/@(?=[A-Za-z0-9-])/g, "@\u200b");
export const bullets = (items: readonly string[], none = "None."): string =>
  items.length ? items.map((x) => `- ${inline(x)}`).join("\n") : none;
