const SECRETS: readonly (readonly [string, RegExp])[] = [
  ["anthropic", /sk-ant-[A-Za-z0-9_-]+/g],
  ["github", /(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g],
  ["slack", /(?:xox[abeoprs]-[A-Za-z0-9-]{10,}|xapp-[A-Za-z0-9-]{10,})/g],
  ["aws", /(?:AKIA|ASIA)[0-9A-Z]{16}/g],
  ["jwt", /eyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
  ["private-key", /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g],
];

const UNREDACTABLE: readonly (readonly [string, RegExp])[] = [
  ["a private key with no end marker", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
];

export type Redaction = {
  text: string;
  redacted: Record<string, number>;
  unredactable: string[];
};

export function redactSecrets(input: string): Redaction {
  const redacted: Record<string, number> = {};
  let text = input;
  for (const [kind, re] of SECRETS) {
    text = text.replace(re, () => {
      redacted[kind] = (redacted[kind] ?? 0) + 1;
      return `<redacted:${kind}>`;
    });
  }
  const unredactable = UNREDACTABLE.filter(([, re]) => re.test(text)).map(([what]) => what);
  return { text, redacted, unredactable };
}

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

export function trimTranscript(jsonl: string): string {
  return jsonl
    .split("\n")
    .map((line) => {
      let entry: unknown;
      try {
        entry = JSON.parse(line);
      } catch {
        return line;
      }
      return isObj(entry) ? JSON.stringify(trimEntry(entry)) : line;
    })
    .join("\n");
}

export const cleanTranscript = (jsonl: string): Redaction => redactSecrets(trimTranscript(jsonl));
