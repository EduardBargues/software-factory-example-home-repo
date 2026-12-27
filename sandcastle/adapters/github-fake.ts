import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

type Failure =
  | "unreachable"
  | "connect-timeout"
  | "connection-refused"
  | "dropped"
  | "route-lost"
  | "answer-cut-off"
  | "timeout"
  | "refused";

type FakeIssue = { repo: string; title: string; body: string; labels: string[] };

export type FakeGithub = {
  fetch: typeof fetch;
  issues: FakeIssue[];
  sends: number;
  failures: Failure[];
  replacesTokenOnFailure: boolean;
  replaceToken: () => void;
  keepTokenInGh: () => void;
};

const FIRST_NUMBER = 100;

const systemError = (code: string, syscall: string, message: string): Error =>
  Object.assign(new Error(message), { code, syscall });

const fetchFailed = (cause: Error): TypeError => new TypeError("fetch failed", { cause });

const refusedAt = (address: string): Error =>
  systemError("ECONNREFUSED", "connect", `connect ECONNREFUSED ${address}`);

const answerTo = (failure: Failure): Response => {
  switch (failure) {
    case "unreachable":
      throw fetchFailed(
        systemError("ENOTFOUND", "getaddrinfo", "getaddrinfo ENOTFOUND api.github.com"),
      );
    case "connect-timeout":
      throw fetchFailed(systemError("ETIMEDOUT", "connect", "connect ETIMEDOUT 140.82.121.6:443"));
    case "connection-refused":
      throw fetchFailed(
        Object.assign(new AggregateError([refusedAt("::1:443"), refusedAt("127.0.0.1:443")]), {
          code: "ECONNREFUSED",
        }),
      );
    case "dropped":
      throw fetchFailed(Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" }));
    case "route-lost":
      throw fetchFailed(systemError("EHOSTUNREACH", "read", "read EHOSTUNREACH"));
    case "answer-cut-off":
      return new Response(
        new ReadableStream({ start: (body) => body.error(new TypeError("terminated")) }),
        { status: 201, headers: { "content-type": "application/json; charset=utf-8" } },
      );
    case "timeout":
      return Response.json({ message: "Gateway Timeout" }, { status: 504 });
    case "refused":
      return Response.json(
        { message: "Resource not accessible by personal access token" },
        { status: 403 },
      );
  }
};

export function fakeGithub(t: TestContext): FakeGithub {
  const saved = { ...process.env };
  t.after(() => {
    process.env = saved;
  });
  t.mock.method(globalThis, "setTimeout", (resume: () => void) => setImmediate(resume));

  let tokens = 0;
  const github: FakeGithub = {
    issues: [],
    sends: 0,
    failures: [],
    replacesTokenOnFailure: false,
    replaceToken() {
      process.env.GH_TOKEN = `fake-token-${++tokens}`;
    },
    keepTokenInGh() {
      const bin = mkdtempSync(join(tmpdir(), "fake-gh-"));
      t.after(() => rmSync(bin, { recursive: true }));
      const script = `#!/bin/sh\n[ "$*" = "auth token" ] && echo fake-token-${tokens}\n`;
      writeFileSync(join(bin, "gh"), script, { mode: 0o755 });
      process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
      delete process.env.GH_TOKEN;
    },
    async fetch(input, init) {
      github.sends++;
      const failure = github.failures.shift();
      if (failure) {
        if (github.replacesTokenOnFailure) github.replaceToken();
        return answerTo(failure);
      }
      if (new Headers(init?.headers).get("authorization") !== `token fake-token-${tokens}`) {
        return Response.json({ message: "Bad credentials" }, { status: 401 });
      }
      const { pathname } = new URL(String(input));
      const [, repo] = /^\/repos\/([^/]+\/[^/]+)\/issues$/.exec(pathname) ?? [];
      if (init?.method !== "POST" || !repo) {
        return assert.fail(`GitHub's fake has no answer for ${init?.method} ${pathname}`);
      }
      const { title, body, labels } = JSON.parse(String(init.body));
      const number = FIRST_NUMBER + github.issues.push({ repo, title, body, labels }) - 1;
      const html_url = `https://github.com/${repo}/issues/${number}`;
      return Response.json({ id: number * 10, number, html_url }, { status: 201 });
    },
  };
  github.replaceToken();
  return github;
}
