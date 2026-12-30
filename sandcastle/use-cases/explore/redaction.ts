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

const LEFTOVERS: readonly (readonly [string, RegExp])[] = [
  ["a private key with no end marker", new RegExp(KEY_START)],
  ["a private key with no start marker", new RegExp(KEY_END)],
];

export const redact = (line: string): string =>
  SECRETS.reduce((text, [kind, shape]) => text.replace(shape, `<redacted:${kind}>`), line);

export const leftoversIn = (lines: readonly string[]): string[] =>
  LEFTOVERS.filter(([, shape]) => lines.some((line) => shape.test(line))).map(([what]) => what);
