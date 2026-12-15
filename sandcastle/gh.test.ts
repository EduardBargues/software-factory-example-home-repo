// Deterministic tests for the gh retry wrapper. No network: exec/sleep are injected.
import { test } from "node:test";
import assert from "node:assert/strict";
import { isRetryable, makeGh } from "./gh.ts";

const fail = (stderr: string): Error =>
  Object.assign(new Error("Command failed: gh …"), { stderr });
const TLS = fail('Post "https://api.github.com/graphql": net/http: TLS handshake timeout\n');
const H502 = fail("HTTP 502: Bad Gateway (https://api.github.com/graphql)\n");
const H404 = fail("GraphQL: Could not resolve to an issue or pull request with the number of 9.\n");

function harness(outcomes: (string | Error)[]) {
  const calls: string[][] = [];
  const sleeps: number[] = [];
  const gh = makeGh({
    exec: (args) => {
      calls.push(args);
      const o = outcomes[calls.length - 1];
      if (o instanceof Error) throw o;
      return o ?? "";
    },
    sleep: (ms) => sleeps.push(ms),
    log: () => {},
    delays: [1, 2, 3],
  });
  return { gh, calls, sleeps };
}

test("the #82 failure: a TLS handshake timeout on a label write is retried, then succeeds", () => {
  const { gh, calls, sleeps } = harness([TLS, "ok"]);
  assert.equal(gh(["issue", "edit", "82", "--add-label", "verdict:easy-call"]), "ok");
  assert.equal(calls.length, 2);
  assert.deepEqual(sleeps, [1]);
});

test("a create is retried when the request never left the machine (TLS handshake)", () => {
  const { gh, calls } = harness([TLS, "url"]);
  assert.equal(gh(["issue", "comment", "1", "--body", "x"], { create: true }), "url");
  assert.equal(calls.length, 2);
});

test("a create is NOT retried on a 502 (it may have been posted) — no duplicate comments", () => {
  const { gh, calls } = harness([H502, "url"]);
  assert.throws(
    () => gh(["issue", "comment", "1", "--body", "x"], { create: true }),
    /Command failed/,
  );
  assert.equal(calls.length, 1);
});

test("an idempotent call IS retried on a 502", () => {
  const { gh, calls } = harness([H502, H502, "ok"]);
  assert.equal(gh(["pr", "ready", "5"]), "ok");
  assert.equal(calls.length, 3);
});

test("non-transient errors (404, validation) throw immediately", () => {
  const { gh, calls } = harness([H404]);
  assert.throws(() => gh(["issue", "view", "9"]));
  assert.equal(calls.length, 1);
  assert.equal(isRetryable(H404), false);
});

test("gives up after the bounded retries and throws the last error", () => {
  const { gh, calls, sleeps } = harness([TLS, TLS, TLS, TLS, "never"]);
  assert.throws(() => gh(["issue", "edit", "1"]), /Command failed/);
  assert.equal(calls.length, 4);
  assert.deepEqual(sleeps, [1, 2, 3]);
});
