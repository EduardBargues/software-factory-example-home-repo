import { z } from "zod";
import { WHOLE_REPORT } from "./report-leaks.ts";

export { leakErrors } from "./report-leaks.ts";

export const OWNER_REPO = String.raw`[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+`;
const PATH_RE = /^(?!\/)(?!~)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9_.\-/]+(?::\d+(?:-\d+)?)?$/;

type Parsed = { data: unknown; error?: undefined } | { data?: undefined; error: string };
const LINE = "One plain line: no markdown headings, no HTML, no absolute or ~ paths.";

export const text = (max: number, description: string) =>
  z.string().max(max).regex(/\S/, "required non-empty string").describe(`${description} ${LINE}`);

export const repoPath = z
  .string()
  .regex(PATH_RE, "must be repo-relative like src/x.py or src/x.py:10-20");

export function parseJson(stdout: string): Parsed {
  try {
    return { data: JSON.parse(stdout) as unknown };
  } catch (e) {
    return {
      error: `the agent output is not valid JSON (${e instanceof Error ? e.message : String(e)})`,
    };
  }
}
const issuePath = (path: readonly PropertyKey[]): string =>
  path.map((k, i) => (typeof k === "number" ? `[${k}]` : `${i ? "." : ""}${String(k)}`)).join("") ||
  WHOLE_REPORT;

export const zodErrors = (error: z.ZodError): string[] =>
  error.issues.map((i) => `${issuePath(i.path)}: ${i.message}`);
export const inline = (s: string): string =>
  s
    .replace(/\s+/g, " ")
    .trim()
    .replace(/@(?=[A-Za-z0-9-])/g, "@\u200b");
export const shown = (s: string): string => inline(s).replace(/<(?=[A-Za-z/!?])/g, "<\u200b");
export const plainLine = (s: string): string => s.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
export const codeList = (items: readonly string[]): string =>
  items.map((x) => `\`${x}\``).join(", ");
