const KEY_START = "-----BEGIN [A-Z ]*PRIVATE KEY-----";
const KEY_END = "-----END [A-Z ]*PRIVATE KEY-----";
const WITHIN_ONE_JSON_STRING = String.raw`(?:(?!-----BEGIN)[^"\\]|\\.)*?`;

const SECRETS: readonly (readonly [string, RegExp])[] = [
  ["anthropic", /sk-ant-[A-Za-z0-9_-]+/g],
  ["github", /(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ["slack", /(?:xox[abeoprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,})/g],
  ["aws", /(?:AKIA|ASIA)[0-9A-Z]{16}/g],
  ["jwt", /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
  ["private-key", new RegExp(`${KEY_START}${WITHIN_ONE_JSON_STRING}${KEY_END}`, "g")],
];

const UNREDACTABLE: readonly (readonly [string, RegExp])[] = [
  ["a private key with no end marker", new RegExp(KEY_START)],
  ["a private key with no start marker", new RegExp(KEY_END)],
];

type Redaction = { text: string; unredactable: string[] };

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

function trimEntry(entry: Record<string, unknown>): Record<string, unknown> {
  const { tool_use_result: _streamCopy, toolUseResult: _sessionCopy, ...rest } = entry;
  const m = rest.message;
  if (!isObj(m) || !Array.isArray(m.content)) return rest;
  const content = m.content.map((c: unknown) => {
    if (!isObj(c) || c.type !== "thinking") return c;
    const { signature: _opaque, ...kept } = c;
    return kept;
  });
  return { ...rest, message: { ...m, content } };
}

function trimLine(line: string): string {
  let entry: unknown;
  try {
    entry = JSON.parse(line);
    // Stryker disable next-line BlockStatement: a line that isn't JSON leaves entry undefined, which isObj turns back into the line
  } catch {
    return line;
  }
  return isObj(entry) ? JSON.stringify(trimEntry(entry)) : line;
}

function redactLine(line: string): string {
  let text = line;
  for (const [kind, shape] of SECRETS) text = text.replace(shape, `<redacted:${kind}>`);
  return text;
}

export function cleanTranscript(jsonl: string): Redaction {
  const lines = jsonl.split("\n").map((line) => redactLine(trimLine(line)));
  const leftovers = UNREDACTABLE.filter(([, shape]) => lines.some((line) => shape.test(line)));
  return { text: lines.join("\n"), unredactable: leftovers.map(([what]) => what) };
}
