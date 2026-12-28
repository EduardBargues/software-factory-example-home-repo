import { addCounts, redact } from "./redaction.ts";
import type { SecretCounts } from "./redaction.ts";

type Tokens = { input: number; output: number; cache_read: number; cache_creation: number };

export type Usage = { tokens?: Tokens; cost_usd?: number };

type Fields = Record<string, unknown>;

export type CleanTranscript = { text: string; secrets: SecretCounts; leftovers: string[] };

const isObject = (value: unknown): value is Fields =>
  value !== null && typeof value === "object" && !Array.isArray(value);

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
  const { tool_use_result: _secondCopy, ...rest } = entry;
  const { message } = rest;
  if (!isObject(message) || !Array.isArray(message.content)) return JSON.stringify(rest);
  const content = message.content.map((block: unknown) => {
    if (!isObject(block) || block.type !== "thinking") return block;
    const { signature: _opaque, ...kept } = block;
    return kept;
  });
  return JSON.stringify({ ...rest, message: { ...message, content } });
}

export function cleanTranscript(transcript: string): CleanTranscript {
  const lines = transcript.split("\n").map((line) => redact(trimmed(line)));
  return {
    text: lines.map(({ text }) => text).join("\n"),
    secrets: lines.reduce((total, { secrets }) => addCounts(total, secrets), {}),
    leftovers: [...new Set(lines.flatMap(({ leftovers }) => leftovers))],
  };
}

function tokensOf(usages: readonly Fields[]): Tokens {
  const total = (field: string): number =>
    usages.reduce((sum, usage) => sum + Number(usage[field] ?? 0), 0);
  return {
    input: total("input_tokens"),
    output: total("output_tokens"),
    cache_read: total("cache_read_input_tokens"),
    cache_creation: total("cache_creation_input_tokens"),
  };
}

const isTokenCount = (value: unknown): boolean => Number.isInteger(value) && Number(value) >= 0;

const isCost = (value: unknown): value is number => typeof value === "number" && value >= 0;

const hasValidCounts = (usage: Fields): boolean =>
  [
    usage.input_tokens,
    usage.output_tokens,
    usage.cache_read_input_tokens,
    usage.cache_creation_input_tokens,
  ].every((count) => count === undefined || count === null || isTokenCount(count));

export function usageIn(transcript: string): Usage {
  const entries = transcript
    .split("\n")
    .map(entryIn)
    .filter((entry) => entry !== undefined);
  const byMessage = new Map<unknown, Fields>();
  for (const { type, message } of entries) {
    if (type === "assistant" && isObject(message) && isObject(message.usage)) {
      byMessage.set(message.id, message.usage);
    }
  }
  const final = entries.findLast(({ type }) => type === "result");
  const usages = isObject(final?.usage) ? [final.usage] : [...byMessage.values()];
  const cost = final?.total_cost_usd;
  if (!usages.every(hasValidCounts) || (cost !== undefined && !isCost(cost))) return {};
  return {
    ...(usages.length ? { tokens: tokensOf(usages) } : {}),
    ...(isCost(cost) ? { cost_usd: cost } : {}),
  };
}
