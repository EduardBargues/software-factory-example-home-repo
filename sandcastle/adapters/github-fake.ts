import type { TestContext } from "node:test";
import assert from "node:assert/strict";

type Failure = "unreachable" | "dropped" | "timeout" | "refused";

type FakeIssue = { repo: string; title: string; body: string; labels: string[] };

export type FakeGithub = {
  fetch: typeof fetch;
  issues: FakeIssue[];
  sends: number;
  failures: Failure[];
  replaceToken: () => void;
};

const FIRST_NUMBER = 100;

const networkError = (code: string, message: string): TypeError =>
  new TypeError("fetch failed", { cause: Object.assign(new Error(message), { code }) });

const answerTo = (failure: Failure): Response => {
  switch (failure) {
    case "unreachable":
      throw networkError("ENOTFOUND", "getaddrinfo ENOTFOUND api.github.com");
    case "dropped":
      throw networkError("UND_ERR_SOCKET", "other side closed");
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
  const savedToken = process.env.GH_TOKEN;
  t.after(() => {
    if (savedToken === undefined) delete process.env.GH_TOKEN;
    else process.env.GH_TOKEN = savedToken;
  });
  t.mock.method(globalThis, "setTimeout", (resume: () => void) => setImmediate(resume));

  let tokens = 0;
  const github: FakeGithub = {
    issues: [],
    sends: 0,
    failures: [],
    replaceToken() {
      process.env.GH_TOKEN = `fake-token-${++tokens}`;
    },
    async fetch(input, init) {
      github.sends++;
      const failure = github.failures.shift();
      if (failure) return answerTo(failure);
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
