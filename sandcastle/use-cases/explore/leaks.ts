import { WHOLE_REPORT } from "./report-core.ts";

const HOST_LEAK_RE =
  /(?:^|[\s`'"(<>|])(?:\/Users\/|\/home\/|\/private\/|\/var\/folders\/|~\/)|\.sandcastle\/worktrees/;
const TAG_START_RE = /<\/?[A-Za-z!]/;
const ESCAPE_OR_BACKTICKS_RE = /\\[\s\S]|`+/g;
const SLACK_LINK_RE = /<https?:\/\/[^\s<>|]+(?:\|[^<>]*)?>/g;

type CheckerOptions = {
  repoRoot?: string | undefined;
  home?: string | undefined;
  slackLinks?: boolean | undefined;
};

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

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
