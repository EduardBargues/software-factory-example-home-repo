import { z } from "zod";

const HOST_LEAK_RE =
  /(?:^|[\s`'"(<>|])(?:\/Users\/|\/home\/|\/private\/|\/var\/folders\/|~\/)|\.sandcastle\/worktrees/;
const TAG_START_RE = /<\/?[A-Za-z!]/;
const ESCAPE_OR_BACKTICKS_RE = /\\[\s\S]|`+/g;
const SLACK_LINK_RE = /<https?:\/\/[^\s<>|]+(?:\|[^<>]*)?>/g;
export const OWNER_REPO = String.raw`[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+`;
const PATH_RE = /^(?!\/)(?!~)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9_.\-/]+(?::\d+(?:-\d+)?)?$/;

type Parsed = { data: unknown; error?: undefined } | { data?: undefined; error: string };

type CheckerOptions = {
  repoRoot?: string | undefined;
  home?: string | undefined;
  slackLinks?: boolean | undefined;
};

const WHOLE_REPORT = "(report)";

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

function leakIn(v: string, { repoRoot, home, slackLinks }: CheckerOptions): string[] {
  const errors: string[] = [];
  if (TAG_START_RE.test(outsideCodeSpans(slackLinks ? v.replace(SLACK_LINK_RE, "") : v)))
    errors.push("HTML/tags are not allowed");
  if (HOST_LEAK_RE.test(v) || [repoRoot, home].some((p) => p && v.includes(p))) {
    errors.push("contains a local/absolute path");
  }
  return errors;
}

export function leakErrors(v: unknown, opts: CheckerOptions = {}, path = ""): string[] {
  if (typeof v === "string") return leakIn(v, opts).map((e) => `${path || WHOLE_REPORT}: ${e}`);
  if (Array.isArray(v)) return v.flatMap((x: unknown, i) => leakErrors(x, opts, `${path}[${i}]`));
  if (isObj(v)) {
    return Object.entries(v).flatMap(([k, x]) => leakErrors(x, opts, path ? `${path}.${k}` : k));
  }
  return [];
}

const issuePath = (path: readonly PropertyKey[]): string =>
  path.map((k, i) => (typeof k === "number" ? `[${k}]` : `${i ? "." : ""}${String(k)}`)).join("") ||
  WHOLE_REPORT;

export const zodErrors = (error: z.ZodError): string[] =>
  error.issues.map((i) => `${issuePath(i.path)}: ${i.message}`);

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

export const inline = (s: string): string =>
  s
    .replace(/\s+/g, " ")
    .trim()
    .replace(/@(?=[A-Za-z0-9-])/g, "@\u200b");
export const plainLine = (s: string): string => s.replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
export const codeList = (items: readonly string[]): string =>
  items.map((x) => `\`${x}\``).join(", ");
export const bullets = (items: readonly string[], none = "None."): string =>
  items.length ? items.map((x) => `- ${inline(x)}`).join("\n") : none;
