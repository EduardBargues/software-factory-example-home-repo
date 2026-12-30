const TRANSIENT_RE =
  /TLS handshake timeout|error connecting to|dial tcp|no such host|connection refused|network is unreachable|could not resolve host|HTTP 5\d\d|\bEOF\b|i\/o timeout|connection reset|timeout awaiting response headers|context deadline exceeded/i;

export const DEFAULT_DELAYS_MS = [2000, 5000, 10000];

const field = (e: unknown, key: "stderr" | "message"): string => {
  if (e === null || typeof e !== "object" || !(key in e)) return "";
  const v: unknown = (e as Record<string, unknown>)[key];
  return v === null || v === undefined ? "" : String(v);
};

const errText = (e: unknown): string => `${field(e, "stderr")}\n${field(e, "message")}`;

export const isRetryable = (err: unknown): boolean => TRANSIENT_RE.test(errText(err));
