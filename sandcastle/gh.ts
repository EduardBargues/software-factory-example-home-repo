// The runners' one way to call `gh` (the developer's own auth — never FACTORY_PAT), with a bounded
// retry on TRANSIENT network failures. Why: a single TLS handshake timeout on the verdict-label write
// lost a whole explore run (grill-bot #82) — the comment landed, the label didn't, and the loop's
// attempted-set never retries in the same session.
//
// Retry is safe by construction:
//   - idempotent calls (reads, label add/remove, `pr ready`, `pr edit`) retry on any transient error;
//   - CREATES (`issue comment`, `pr comment`, `pr create`) pass { create: true } and retry ONLY when
//     the request provably never reached GitHub (DNS / connect / TLS handshake). A timeout AFTER the
//     request was sent may have succeeded server-side, so a create never retries on it — no
//     duplicate comments or PRs.
// Non-transient errors (404, validation, auth) are thrown immediately.

import { execFileSync } from "node:child_process";

// The request never left this machine — safe to retry anything.
const NOT_SENT_RE =
  /TLS handshake timeout|dial tcp|no such host|connection refused|network is unreachable|could not resolve host/i;
// Transient, but the request MAY have reached GitHub — retry only idempotent calls.
const MAYBE_SENT_RE =
  /HTTP 50[234]|i\/o timeout|connection reset|unexpected EOF|timeout awaiting response headers|context deadline exceeded/i;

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

/** Whether a failed gh call may be retried. */
export function isRetryable(err: unknown, { create = false }: { create?: boolean } = {}): boolean {
  const t = errText(err);
  if (NOT_SENT_RE.test(t)) return true;
  return !create && MAYBE_SENT_RE.test(t);
}

const sleepSync = (ms: number): string =>
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * Factory: a `gh(args, opts)` with injectable exec/sleep/log (tests) — production uses `gh` below.
 */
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

export const gh = makeGh();
