import timers from "node:timers/promises";
import { failureOf } from "./errors.ts";
import type { Failure } from "./errors.ts";

const TRANSIENT_RE =
  /TLS handshake timeout|error connecting to|dial tcp|no such host|connection refused|network is unreachable|could not resolve host|HTTP 5\d\d|\bEOF\b|i\/o timeout|connection reset|timeout awaiting response headers|context deadline exceeded/i;

const DEFAULT_DELAYS_MS = [2000, 5000, 10000];

export const isRetryable = ({ stderr }: { stderr: string }): boolean => TRANSIENT_RE.test(stderr);

async function sendAgainAfter<T>(
  outcomes: readonly Failure["outcome"][],
  request: () => Promise<T>,
): Promise<T> {
  for (const delay of DEFAULT_DELAYS_MS) {
    try {
      return await request();
    } catch (error) {
      if (!outcomes.includes(failureOf(error).outcome)) throw error;
    }
    await timers.setTimeout(delay);
  }
  return request();
}

export const sendUntilReceived = <T>(request: () => Promise<T>): Promise<T> =>
  sendAgainAfter(["never-sent"], request);

export const readUntilAnswered = <T>(request: () => Promise<T>): Promise<T> =>
  sendAgainAfter(["never-sent", "unknown"], request);
