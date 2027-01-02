import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import timers from "node:timers/promises";
import { cutOff, pageOf, timedOut } from "./answers.ts";
import { brokenAnswerOr, cycleAnswer } from "./github-cycle.ts";
import type { FakeCycle } from "./github-cycle.ts";
import { REPO_PATH, repoAnswers, repoQueryAnswer } from "./github-repo.ts";
import type { FakeRepo } from "./github-repo.ts";

type Failure =
  | "unreachable"
  | "connect-timeout"
  | "connection-refused"
  | "dropped"
  | "route-lost"
  | "connect-timeout-fired"
  | "one-address-resets"
  | "answer-cut-off"
  | "timeout"
  | "timeout-page"
  | "refused"
  | "server-error";

export type FakeIssue = {
  repo: string;
  number: number;
  title: string;
  body: string;
  labels: string[];
  parent: string | null;
  state: "open" | "closed";
  isPullRequest: boolean;
  blockers: { repo: string; number: number }[];
  comments: string[];
  peopleSay: string[];
  ownerSays: string[];
  actionsSay: string[];
  createdAt: string;
  authorAssociation: string;
};

type Action =
  | "GET issues"
  | "POST issues"
  | "GET issue"
  | "PATCH issue"
  | "GET issue/dependencies/blocked_by"
  | "GET issue/parent"
  | "GET issue/comments"
  | "POST issue/comments"
  | "PATCH comment"
  | "POST issue/labels"
  | "DELETE issue/labels"
  | "POST issue/sub_issues";

export type FakeGithub = {
  fetch: typeof fetch;
  issues: FakeIssue[];
  writes: { did: string; body?: string }[];
  sends: number;
  failures: (Failure | null)[];
  outage?: { status: number; message: string };
  refusedLabel?: string;
  refusesComments?: boolean;
  blockersAnswers: Map<number, () => Response>;
  parentAnswers: Map<number, () => Response>;
  replacesTokenOnFailure: boolean;
  replaceToken: () => void;
  keepTokenInGh: () => void;
  holdNoToken: () => void;
  ghAnswers: (script: string) => void;
};

const FIRST_NUMBER = 100;
const FIRST_BOT_COMMENT = 1000;

const idOf = (number: number): number => number * 10;

const ISSUES_PATH = /^\/repos\/([^/]+\/[^/]+)\/issues(?:\/(\d+)(\/.+)?)?$/;
const COMMENT_PATH = /^\/repos\/([^/]+\/[^/]+)\/issues\/comments\/(\d+)$/;
const LABEL_PATH = /^\/labels\/(.+)$/;

export const newIssue = (
  issue: Pick<FakeIssue, "repo" | "number" | "title"> & Partial<FakeIssue>,
): FakeIssue => ({
  body: "",
  labels: [],
  parent: null,
  state: "open",
  isPullRequest: false,
  blockers: [],
  comments: [],
  peopleSay: [],
  ownerSays: [],
  actionsSay: [],
  createdAt: "2026-11-01T00:00:00Z",
  authorAssociation: "OWNER",
  ...issue,
});

const commentIdOf = ({ number }: FakeIssue, index: number): number =>
  number * FIRST_BOT_COMMENT + index;

const commentUrlOf = (issue: FakeIssue, id: number): string =>
  `https://github.com/${issue.repo}/issues/${issue.number}#issuecomment-${id}`;

const labelsOf = ({ labels }: FakeIssue): object[] => labels.map((name) => ({ name }));

const answerFor = (issue: FakeIssue): object => ({
  id: idOf(issue.number),
  number: issue.number,
  html_url: `https://github.com/${issue.repo}/issues/${issue.number}`,
  repository_url: `https://api.github.com/repos/${issue.repo}`,
  title: issue.title,
  body: issue.body || null,
  state: issue.state,
  created_at: issue.createdAt,
  author_association: issue.authorAssociation,
  labels: labelsOf(issue),
  closed_at: issue.state === "closed" ? "2026-12-01T00:00:00Z" : null,
  ...(issue.isPullRequest ? { pull_request: {} } : {}),
});

const systemError = (code: string, syscall: string, message: string): Error =>
  Object.assign(new Error(message), { code, syscall });

const fetchFailed = (cause: Error): TypeError => new TypeError("fetch failed", { cause });

const refusedAt = (address: string): Error =>
  systemError("ECONNREFUSED", "connect", `connect ECONNREFUSED ${address}`);

const ANSWER_NAMES: Record<string, string> = {
  "actions/artifacts": "the kept runs",
  "actions/workflows": "the review runs",
};

const answerTo = (failure: Failure, method: string | undefined): Response => {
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
    case "connect-timeout-fired":
      throw fetchFailed(
        Object.assign(new Error("Connect Timeout Error (attempted address: api.github.com:443)"), {
          code: "UND_ERR_CONNECT_TIMEOUT",
        }),
      );
    case "one-address-resets":
      throw fetchFailed(
        new AggregateError([
          refusedAt("::1:443"),
          systemError("ECONNRESET", "read", "read ECONNRESET"),
        ]),
      );
    case "answer-cut-off":
      return cutOff(method === "POST" ? 201 : 200);
    case "timeout":
      return timedOut();
    case "timeout-page":
      return new Response("<html>\r\n<head><title>504 Gateway Time-out</title></head>\r\n</html>", {
        status: 504,
        headers: { "content-type": "text/html" },
      });
    case "refused":
      return Response.json(
        { message: "Resource not accessible by personal access token" },
        { status: 403 },
      );
    case "server-error":
      return Response.json({ message: "Server Error" }, { status: 500 });
  }
};

export function fakeGithub(
  t: TestContext,
  answers: readonly Action[],
  { repository, cycle }: { repository?: FakeRepo; cycle?: FakeCycle } = {},
): FakeGithub {
  const answerForRepo = repository && repoAnswers(repository);
  const saved = { ...process.env };
  t.after(() => {
    for (const name of Object.keys(process.env)) if (!(name in saved)) delete process.env[name];
    Object.assign(process.env, saved);
  });
  t.mock.method(globalThis, "setTimeout", (resume: () => void) => setImmediate(resume));
  t.mock.method(timers, "setTimeout", () => new Promise(setImmediate));

  let tokens = 0;
  const github: FakeGithub = {
    issues: [],
    writes: [],
    sends: 0,
    failures: [],
    blockersAnswers: new Map(),
    parentAnswers: new Map(),
    replacesTokenOnFailure: false,
    replaceToken() {
      process.env.GH_TOKEN = `fake-token-${++tokens}`;
    },
    keepTokenInGh() {
      github.ghAnswers(`[ "$*" = "auth token" ] && echo fake-token-${tokens}\n`);
    },
    holdNoToken() {
      github.ghAnswers("echo 'You are not logged into any GitHub hosts.' >&2\nexit 1\n");
    },
    ghAnswers(script) {
      const bin = mkdtempSync(join(tmpdir(), "fake-gh-"));
      t.after(() => rmSync(bin, { recursive: true }));
      writeFileSync(join(bin, "gh"), `#!/bin/sh\n${script}`, { mode: 0o755 });
      process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;
      delete process.env.GH_TOKEN;
    },
    async fetch(input, init) {
      const { pathname, searchParams } = new URL(String(input));
      const [, askedRepo, kind, name = ""] = REPO_PATH.exec(pathname) ?? [];
      const [, commentRepo, commentId] = COMMENT_PATH.exec(pathname) ?? [];
      const [, repo = commentRepo ?? "", number, rest = ""] = ISSUES_PATH.exec(pathname) ?? [];
      const [, label = ""] = LABEL_PATH.exec(rest) ?? [];
      const asked = commentId
        ? `${init?.method} comment`
        : `${init?.method} ${number ? "issue" : "issues"}${label ? "/labels" : rest}`;
      const action = repo ? answers.find((answer) => answer === asked) : undefined;
      if (action === "POST issues") github.sends++;
      if (github.outage) {
        const { status, message } = github.outage;
        return Response.json({ message }, { status });
      }
      const failure = github.failures.shift();
      if (failure) {
        if (github.replacesTokenOnFailure) github.replaceToken();
        return answerTo(failure, init?.method);
      }
      if (new Headers(init?.headers).get("authorization") !== `token fake-token-${tokens}`) {
        return Response.json({ message: "Bad credentials" }, { status: 401 });
      }
      const sent = init?.body ? JSON.parse(String(init.body)) : {};
      const accept = new Headers(init?.headers).get("accept");
      const answered = cycle && cycleAnswer(cycle, { url: String(input), sent, accept });
      if (answered) return Object.defineProperty(answered, "url", { value: String(input) });
      if (repository && pathname === "/graphql") {
        const answer = repoQueryAnswer(repository, sent);
        return Object.defineProperty(answer, "url", { value: String(input) });
      }
      if (kind && answerForRepo) {
        if (repository.name !== undefined && askedRepo !== repository.name) {
          return Response.json({ message: "Not Found" }, { status: 404 });
        }
        const method = init?.method ?? "GET";
        const answer = () => answerForRepo(kind, name, { method, url: String(input), sent });
        const answerName = ANSWER_NAMES[kind];
        const response =
          cycle && answerName
            ? brokenAnswerOr(cycle, answerName, { misshapen: {}, answer })
            : answer();
        return Object.defineProperty(response, "url", { value: String(input) });
      }
      assert.ok(action, `GitHub's fake has no answer for ${init?.method} ${pathname}`);
      const target = github.issues.find((i) => i.repo === repo && i.number === Number(number));
      if (action === "GET issues") {
        const state = searchParams.get("state");
        const labels = searchParams.get("labels")?.split(",") ?? [];
        const matching = github.issues
          .filter((i) => i.repo === repo && i.state === state)
          .filter((i) => labels.every((name) => i.labels.includes(name)));
        const { shown, headers } = pageOf(matching, String(input));
        const answer = () => Response.json(shown.map(answerFor), { headers });
        return cycle
          ? brokenAnswerOr(cycle, "the open retro issues", { misshapen: [{}], answer })
          : answer();
      }
      if (action === "POST issues") {
        const { title, body, labels } = sent;
        const next = Math.max(FIRST_NUMBER - 1, ...github.issues.map((i) => i.number)) + 1;
        const created = newIssue({ repo, number: next, title, body, labels });
        github.issues.push(created);
        github.writes.push({ did: `created ${repo}#${next}`, body });
        return Response.json(answerFor(created), { status: 201 });
      }
      if (action === "PATCH comment") {
        if (Number(commentId) < FIRST_BOT_COMMENT) {
          return Response.json({ message: "Forbidden" }, { status: 403 });
        }
        const written = github.issues.find(
          (i) => i.repo === repo && i.comments[Number(commentId) - commentIdOf(i, 0)] !== undefined,
        );
        if (!written) return Response.json({ message: "Not Found" }, { status: 404 });
        written.comments[Number(commentId) - commentIdOf(written, 0)] = sent.body;
        github.writes.push({ did: `rewrote a comment on ${repo}#${written.number}` });
        return Response.json({ id: Number(commentId) });
      }
      if (!target) return Response.json({ message: "Not Found" }, { status: 404 });
      switch (action) {
        case "GET issue":
          return Response.json(answerFor(target));
        case "PATCH issue": {
          Object.assign(target, sent);
          github.writes.push({ did: `rewrote ${repo}#${target.number}`, body: sent.body });
          return Response.json(answerFor(target));
        }
        case "GET issue/dependencies/blocked_by": {
          const broken = github.blockersAnswers.get(target.number)?.();
          if (broken) return Object.defineProperty(broken, "url", { value: String(input) });
          return Response.json(
            github.issues
              .filter((i) =>
                target.blockers.some((b) => b.repo === i.repo && b.number === i.number),
              )
              .map(answerFor),
          );
        }
        case "GET issue/parent": {
          const broken = github.parentAnswers.get(target.number)?.();
          if (broken) return Object.defineProperty(broken, "url", { value: String(input) });
          const parent = github.issues.find((i) => `${i.repo}#${i.number}` === target.parent);
          return parent
            ? Response.json(answerFor(parent))
            : Response.json({ message: "No parent issue found" }, { status: 404 });
        }
        case "GET issue/comments": {
          const said = [
            ...target.peopleSay.map((body, index) => ({
              id: index + 1,
              html_url: commentUrlOf(target, index + 1),
              body,
              user: { type: "User", login: "someone" },
              author_association: "NONE",
            })),
            ...target.ownerSays.map((body, index) => ({
              id: target.peopleSay.length + index + 1,
              html_url: commentUrlOf(target, target.peopleSay.length + index + 1),
              body,
              user: { type: "User", login: "the-owner" },
              author_association: "OWNER",
            })),
            ...target.actionsSay.map((body, index) => ({
              id: target.peopleSay.length + target.ownerSays.length + index + 1,
              html_url: commentUrlOf(
                target,
                target.peopleSay.length + target.ownerSays.length + index + 1,
              ),
              body,
              user: { type: "Bot", login: "github-actions[bot]" },
              author_association: "NONE",
            })),
            ...target.comments.map((body, index) => ({
              id: commentIdOf(target, index),
              html_url: commentUrlOf(target, commentIdOf(target, index)),
              body,
              user: { type: "Bot" },
              author_association: "OWNER",
            })),
          ];
          const { shown, headers } = pageOf(said, String(input));
          return Response.json(shown, { headers });
        }
        case "POST issue/comments": {
          if (github.refusesComments) {
            return Response.json({ message: "Resource not accessible" }, { status: 403 });
          }
          target.comments.push(sent.body);
          github.writes.push({ did: `commented on ${repo}#${target.number}`, body: sent.body });
          const id = commentIdOf(target, target.comments.length - 1);
          return Response.json({ id, html_url: commentUrlOf(target, id) }, { status: 201 });
        }
        case "POST issue/labels":
          if (sent.labels.includes(github.refusedLabel)) {
            return Response.json({ message: "Resource not accessible" }, { status: 403 });
          }
          target.labels = [...new Set([...target.labels, ...sent.labels])];
          return Response.json(labelsOf(target));
        case "DELETE issue/labels": {
          const removed = decodeURIComponent(label);
          if (!target.labels.includes(removed)) {
            return Response.json({ message: "Label does not exist" }, { status: 404 });
          }
          target.labels = target.labels.filter((name) => name !== removed);
          return Response.json(labelsOf(target));
        }
        case "POST issue/sub_issues": {
          const child = github.issues.find((i) => idOf(i.number) === sent.sub_issue_id);
          assert.ok(child, `GitHub's fake can't link ${sent.sub_issue_id} at ${pathname}`);
          child.parent = `${repo}#${target.number}`;
          github.writes.push({ did: `linked ${child.repo}#${child.number}` });
          return Response.json(answerFor(target), { status: 201 });
        }
      }
    },
  };
  github.replaceToken();
  return github;
}
