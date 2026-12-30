import type { z } from "zod";

const HOST_LEAK_RE =
  /(?:^|[\s`'"(<>|])(?:\/Users\/|\/home\/|\/private\/|\/var\/folders\/|~\/)|\.sandcastle\/worktrees/;
const HTML_RE = /<\/?[A-Za-z!][^>]*>/;

type CheckerOptions = { repoRoot?: string | undefined; home?: string | undefined };

const WHOLE_REPORT = "(report)";

function leakIn(v: string, { repoRoot, home }: CheckerOptions): string[] {
  const errors: string[] = [];
  if (HTML_RE.test(v)) errors.push("HTML/tags are not allowed");
  if (HOST_LEAK_RE.test(v) || [repoRoot, home].some((p) => p && v.includes(p))) {
    errors.push("contains a local/absolute path");
  }
  return errors;
}

export const leakErrors = (v: string, opts: CheckerOptions = {}): string[] =>
  leakIn(v, opts).map((e) => `${WHOLE_REPORT}: ${e}`);

const issuePath = (path: readonly PropertyKey[]): string =>
  path.map((k, i) => (typeof k === "number" ? `[${k}]` : `${i ? "." : ""}${String(k)}`)).join("") ||
  WHOLE_REPORT;

export const zodErrors = (error: z.ZodError): string[] =>
  error.issues.map((i) => `${issuePath(i.path)}: ${i.message}`);

export const plainLine = (s: string): string => s.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
export const codeList = (items: readonly string[]): string =>
  items.map((x) => `\`${x}\``).join(", ");
