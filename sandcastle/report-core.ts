import type { z } from "zod";

const HOST_LEAK_RE =
  /(?:^|[\s`'"(])(?:\/Users\/|\/home\/|\/private\/|\/var\/folders\/|~\/)|\.sandcastle\/worktrees/;
const HTML_RE = /<\/?[A-Za-z!][^>]*>/;
export const PATH_RE = /^(?!\/)(?!~)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9_.\-/]+(?::\d+(?:-\d+)?)?$/;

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

export function parseJson(stdout: string): Parsed {
  try {
    return { data: JSON.parse(stdout) as unknown };
  } catch (e) {
    return {
      error: `the agent output is not valid JSON (${e instanceof Error ? e.message : String(e)})`,
    };
  }
}

function leakIn(v: string, { repoRoot, home }: CheckerOptions): string[] {
  const errors: string[] = [];
  if (HTML_RE.test(v)) errors.push("HTML/tags are not allowed");
  if (HOST_LEAK_RE.test(v) || [repoRoot, home].some((p) => p && v.includes(p))) {
    errors.push("contains a local/absolute path");
  }
  return errors;
}

export function leakErrors(v: unknown, opts: CheckerOptions = {}, path = ""): string[] {
  if (typeof v === "string") return leakIn(v, opts).map((e) => `${path}: ${e}`);
  if (Array.isArray(v)) return v.flatMap((x: unknown, i) => leakErrors(x, opts, `${path}[${i}]`));
  if (isObj(v)) {
    return Object.entries(v).flatMap(([k, x]) => leakErrors(x, opts, path ? `${path}.${k}` : k));
  }
  return [];
}

const issuePath = (path: readonly PropertyKey[]): string =>
  path.map((k, i) => (typeof k === "number" ? `[${k}]` : `${i ? "." : ""}${String(k)}`)).join("") ||
  "(report)";

export const zodErrors = (error: z.ZodError): string[] =>
  error.issues.map((i) => `${issuePath(i.path)}: ${i.message}`);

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

export function makeChecker(opts: CheckerOptions = {}): Checker {
  const errors: string[] = [];
  const c: Checker = {
    errors,
    str(path, v, max) {
      if (typeof v !== "string" || !v.trim()) {
        errors.push(`${path}: required non-empty string`);
        return;
      }
      if (v.length > max) errors.push(`${path}: ${v.length} chars, max ${max}`);
      for (const e of leakIn(v, opts)) errors.push(`${path}: ${e}`);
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

export const inline = (s: string): string =>
  s
    .replace(/\s+/g, " ")
    .trim()
    .replace(/@(?=[A-Za-z0-9-])/g, "@\u200b");
export const bullets = (items: readonly string[], none = "None."): string =>
  items.length ? items.map((x) => `- ${inline(x)}`).join("\n") : none;
