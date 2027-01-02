const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export const firstLineOf = (e: unknown): string => messageOf(e).split("\n", 1).join();

export type Failure = { outcome: "never-sent" | "unknown" | "rejected"; reason: string };

// Stryker disable next-line StringLiteral: no caller tells "rejected" from any outcome other than "never-sent" and "unknown"
const REJECTED = "rejected";

export class GithubError extends Error {
  readonly status: number | undefined;
  readonly failure: Failure;

  constructor(
    status: number | undefined,
    message: string,
    failure: Failure = { outcome: REJECTED, reason: message },
  ) {
    super(status === undefined ? message : `${status} ${message}`);
    this.status = status;
    this.failure = failure;
  }
}

const CONNECTING: readonly unknown[] = ["getaddrinfo", "connect"];

function networkErrorsOf(error: unknown): unknown[] {
  const fetchError = error instanceof Error ? error.cause : undefined;
  const cause = fetchError instanceof Error ? fetchError.cause : undefined;
  return cause instanceof AggregateError ? cause.errors : [cause];
}

const neverConnected = (error: unknown): boolean =>
  error instanceof Error &&
  (("syscall" in error && CONNECTING.includes(error.syscall)) ||
    ("code" in error && error.code === "UND_ERR_CONNECT_TIMEOUT"));

export function failureOf(error: unknown): Failure {
  if (error instanceof GithubError) return error.failure;
  const networkErrors = networkErrorsOf(error);
  const reason = firstLineOf(networkErrors[0] ?? error);
  // Stryker disable next-line MethodExpression: Node only gathers failed connects in an AggregateError, so every and some agree
  if (networkErrors.every(neverConnected)) return { outcome: "never-sent", reason };
  const { status, response } = Object(error) as { status?: unknown; response?: unknown };
  if (status === undefined) return { outcome: REJECTED, reason };
  if (!response) return { outcome: "unknown", reason };
  const outcome = Number(status) >= 500 ? "unknown" : REJECTED;
  const answer = reason.startsWith("<") ? "with an HTML page" : reason;
  return { outcome, reason: `${status} ${answer}` };
}
