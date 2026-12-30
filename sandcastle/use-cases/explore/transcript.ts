import { leftoversIn, redact } from "./redaction.ts";

type Fields = Record<string, unknown>;

export type Usage = {
  tokens?: { input: number; output: number; cache_read: number; cache_creation: number };
  cost_usd?: number;
};

const isObject = (value: unknown): value is Fields =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isNumber = (value: unknown): value is number => typeof value === "number";

function entryIn(line: string): Fields | undefined {
  try {
    const entry: unknown = JSON.parse(line);
    return isObject(entry) ? entry : undefined;
  } catch {
    return undefined;
  }
}

function trimmed(line: string): string {
  const entry = entryIn(line);
  if (!entry) return line;
  const { tool_use_result: _streamCopy, toolUseResult: _sessionCopy, ...rest } = entry;
  const { message } = rest;
  if (!isObject(message) || !Array.isArray(message.content)) return JSON.stringify(rest);
  const content = message.content.map((block: unknown) => {
    if (!isObject(block) || block.type !== "thinking") return block;
    const { signature: _opaque, ...kept } = block;
    return kept;
  });
  return JSON.stringify({ ...rest, message: { ...message, content } });
}

export function cleanTranscript(session: string): { text: string; leftovers: string[] } {
  const lines = session.split("\n").map((line) => redact(trimmed(line)));
  return { text: lines.join("\n"), leftovers: leftoversIn(lines) };
}

function usagePerMessage(entries: readonly Fields[]): Fields[] {
  const byMessage = new Map<string, Fields>();
  for (const { type, message } of entries) {
    if (type !== "assistant" || !isObject(message)) continue;
    const { id, usage } = message;
    if (typeof id === "string" && isObject(usage)) byMessage.set(id, usage);
  }
  return [...byMessage.values()];
}

export function usageIn(session: string): Usage {
  const entries = session
    .split("\n")
    .map(entryIn)
    .filter((entry) => entry !== undefined);
  const results = entries.filter(({ type }) => type === "result");
  const final = results.map(({ usage }) => usage).findLast(isObject);
  const usages = final ? [final] : usagePerMessage(entries);
  const total = (field: string): number =>
    usages.map((usage) => usage[field]).reduce<number>((sum, n) => sum + (isNumber(n) ? n : 0), 0);
  const costs = entries.map(({ costUSD }) => costUSD).filter(isNumber);
  const cost =
    results.map(({ total_cost_usd }) => total_cost_usd).findLast(isNumber) ??
    (costs.length ? costs.reduce((sum, dollars) => sum + dollars) : undefined);
  return {
    ...(usages.length
      ? {
          tokens: {
            input: total("input_tokens"),
            output: total("output_tokens"),
            cache_read: total("cache_read_input_tokens"),
            cache_creation: total("cache_creation_input_tokens"),
          },
        }
      : {}),
    ...(cost === undefined ? {} : { cost_usd: cost }),
  };
}
