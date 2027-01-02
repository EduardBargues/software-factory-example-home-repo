import type { Tokens } from "./run-summary.ts";

const isObj = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);

export function usageFromSession(jsonl: string): { tokens?: Tokens; cost_usd?: number } {
  const byMessage = new Map<string, Record<string, unknown>>();
  let cost: number | undefined;
  let total: number | undefined;
  let final: Record<string, unknown> | undefined;
  for (const line of jsonl.split("\n")) {
    let entry: unknown;
    try {
      entry = JSON.parse(line);
      // Stryker disable next-line BlockStatement: a line that isn't JSON leaves entry undefined, which the next check skips
    } catch {
      continue;
    }
    if (!isObj(entry)) continue;
    if (typeof entry.costUSD === "number") cost = (cost ?? 0) + entry.costUSD;
    if (entry.type === "result" && typeof entry.total_cost_usd === "number") {
      total = entry.total_cost_usd;
    }
    if (entry.type === "result" && isObj(entry.usage)) final = entry.usage;
    const m = entry.message;
    if (entry.type === "assistant" && isObj(m) && isObj(m.usage) && typeof m.id === "string") {
      byMessage.set(m.id, m.usage);
    }
  }
  const n = (u: Record<string, unknown>, k: string): number =>
    typeof u[k] === "number" ? (u[k] as number) : 0;
  const all = final ? [final] : [...byMessage.values()];
  const sum = (k: string) => all.reduce((acc, u) => acc + n(u, k), 0);
  const tokens = {
    input: sum("input_tokens"),
    output: sum("output_tokens"),
    cache_read: sum("cache_read_input_tokens"),
    cache_creation: sum("cache_creation_input_tokens"),
  };
  return { ...(all.length ? { tokens } : {}), cost_usd: total ?? cost };
}
