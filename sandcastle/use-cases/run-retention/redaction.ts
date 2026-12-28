export type SecretKind = "anthropic" | "github" | "slack" | "aws" | "jwt" | "private-key";

export type SecretCounts = Partial<Record<SecretKind, number>>;

export type Redacted = { text: string; secrets: SecretCounts; leftovers: string[] };

export const REDACTION_MARKERS = /<redacted:[a-z-]+>/g;

const KEY_START = "-----BEGIN [A-Z ]*PRIVATE KEY-----";
const KEY_END = "-----END [A-Z ]*PRIVATE KEY-----";
const WITHIN_ONE_JSON_STRING = String.raw`(?:(?!-----BEGIN)[^"\\]|\\.)*?`;

const SECRETS: readonly (readonly [SecretKind, RegExp])[] = [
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

export function redact(input: string): Redacted {
  const secrets: SecretCounts = {};
  let text = input;
  for (const [kind, shape] of SECRETS) {
    text = text.replace(shape, () => {
      secrets[kind] = (secrets[kind] ?? 0) + 1;
      return `<redacted:${kind}>`;
    });
  }
  const leftovers = LEFTOVERS.filter(([, shape]) => shape.test(text)).map(([what]) => what);
  return { text, secrets, leftovers };
}

export function addCounts(some: SecretCounts, more: SecretCounts): SecretCounts {
  const total = { ...some };
  for (const [kind, count] of Object.entries(more) as [SecretKind, number][]) {
    total[kind] = (total[kind] ?? 0) + count;
  }
  return total;
}
