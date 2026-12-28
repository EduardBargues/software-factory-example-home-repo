import { execFileSync } from "node:child_process";

const NOT_SENT_RE =
  /TLS handshake timeout|error connecting to|dial tcp|no such host|connection refused|network is unreachable|could not resolve host/i;
const MAYBE_SENT_RE =
  /HTTP 5\d\d|\bEOF\b|i\/o timeout|connection reset|timeout awaiting response headers|context deadline exceeded/i;

export const DEFAULT_DELAYS_MS = [2000, 5000, 10000];

export type Gh = (args: string[], opts?: { create?: boolean }) => string;

export type GhDeps = {
  exec?: (args: string[]) => string;
  sleep?: (ms: number) => unknown;
  log?: (m: string) => void;
  delays?: readonly number[];
};

const field = (e: unknown, key: "stderr" | "message"): string => {
  if (e === null || typeof e !== "object" || !(key in e)) return "";
  const v: unknown = (e as Record<string, unknown>)[key];
  return v === null || v === undefined ? "" : String(v);
};

const errText = (e: unknown): string => `${field(e, "stderr")}\n${field(e, "message")}`;

export function isRetryable(err: unknown, { create = false }: { create?: boolean } = {}): boolean {
  const t = errText(err);
  if (NOT_SENT_RE.test(t)) return true;
  return !create && MAYBE_SENT_RE.test(t);
}

const sleepSync = (ms: number): string =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

export function makeGh({
  exec = (args: string[]) =>
    execFileSync("gh", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }),
  sleep = sleepSync,
  log = (m: string) => console.error(m),
  delays = DEFAULT_DELAYS_MS,
}: GhDeps = {}): Gh {
  return function gh(args, { create = false } = {}) {
    for (let attempt = 0; ; attempt++) {
      try {
        return exec(args);
      } catch (e) {
        if (attempt >= delays.length || !isRetryable(e, { create })) throw e;
        const first = errText(e).trim().split("\n")[0];
        log(
          `[gh] transient failure on 'gh ${args.slice(0, 2).join(" ")}' (${first}) — retry ${attempt + 1}/${delays.length} in ${(delays[attempt] ?? 0) / 1000}s`,
        );
        sleep(delays[attempt] ?? 0);
      }
    }
  };
}

export const jsonLines = <T>(out: string): T[] =>
  out
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as T);

export const gh = makeGh();
