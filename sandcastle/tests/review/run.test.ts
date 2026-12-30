import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reviewJsonSchema } from "../../interface.ts";
import { BRANCH, FIX, report } from "./dsl.ts";
import type { Shop } from "./dsl.ts";
import { DRY_RUN, POST, SESSION, TOKEN_IN_SHELL, review } from "./run-dsl.ts";

const RECORDED = {
  schema_version: 1,
  task: "review",
  runner: "local",
  repo: "acme/shop",
  target: { kind: "pr", number: 9 },
  model: "claude-opus-5-6",
  tokens: { input: 5, output: 7, cache_read: 0, cache_creation: 0 },
};
const FIXED = report({ fixed: [FIX] });
const LOCAL_LOG = "It ran on a developer's machine: see its run summary there.";
const AGENT_FAILED = `_The review run failed before posting a review: the agent failed. The PR was left as it is. ${LOCAL_LOG}_`;

const fix = (shop: Shop): string => shop.commit(BRANCH, { "src/poll.py": "poll_once()\n" });

const withoutTimes = (summary: Record<string, unknown> | undefined): object => {
  const { started_at: _start, duration_ms: _duration, ...rest } = summary ?? {};
  return rest;
};

const COMMENT = `## Automated review (agent:review)

## Fixed
- \`src/poll.py:3\` — extracted the dedup into a helper

## Left for a human
Nothing.

## Spec
- ✅ Each repo is polled once — new scenario

**Test grading:** skipped, CI has no grading of this commit

**Verdict: fixed** — no findings

---
Fixes are committed on the branch and went through the pre-commit brakes inside the Seatbelt sandbox. Marking ready for human review.

<sub>— local sandcastle review runner (coexisting pilot)</sub>`;

test("a dry run prints the review and publishes nothing", async (t) => {
  const { shop, run, printed, summary, transcript } = await review(t, {
    agent: ({ shop, answer }) => {
      fix(shop);
      return answer(FIXED);
    },
  });
  assert.deepEqual(run, { result: "reviewed", verdict: "fixed" });
  assert.deepEqual(printed, [
    `
===== REVIEW (https://github.com/acme/shop/pull/9) =====

Poll once

${COMMENT}

Verdict: fixed

==========================================
`,
  ]);
  assert.deepEqual([shop.comments, shop.pushed(), shop.pull.draft], [[], shop.head, true]);
  assert.deepEqual(withoutTimes(summary), {
    ...RECORDED,
    outcome: "review-ready",
    detail: "fixed",
    posted: false,
  });
  assert.equal(transcript, SESSION);
});

test("a post prints the review, pushes the fixes and posts it", async (t) => {
  let fixed = "";
  const { shop, run, printed, summary } = await review(t, {
    request: POST,
    agent: ({ shop, answer }) => {
      fixed = fix(shop);
      return answer(FIXED);
    },
  });
  assert.deepEqual(run, { result: "reviewed", verdict: "fixed" });
  assert.equal(printed.length, 1);
  assert.deepEqual(shop.comments, [COMMENT]);
  assert.deepEqual([shop.pushed(), shop.pull.draft], [fixed, false]);
  assert.partialDeepStrictEqual(summary, { outcome: "review-ready", posted: true });
});

test("a review that requires changes is recorded as blocked", async (t) => {
  const left = [{ kind: "blocking", path: null, note: "has no test" }];
  const { run, summary } = await review(t, { agent: ({ answer }) => answer(report({ left })) });
  assert.deepEqual(run, { result: "reviewed", verdict: "changes-required" });
  assert.partialDeepStrictEqual(summary, { outcome: "review-blocked", detail: "changes-required" });
});

test("the agent runs on the PR's own branch and staged files with review's settings", async (t) => {
  const { shop, asked, startedAt } = await review(t);
  assert.deepEqual(
    asked.map(({ sandbox: _sandbox, skillsFolder: _skills, ...settings }) => settings),
    [
      {
        model: "claude-opus-5-6",
        permissionMode: "acceptEdits",
        allowedTools: ["Read", "Grep", "Glob", "Edit", "Write", "Bash", "Skill", "Agent"],
        deniedTools: ["WebFetch", "WebSearch"],
        maxTurns: 250,
        credential: { kind: "subscription-token", token: "shell-token" },
        jsonSchema: reviewJsonSchema,
        branch: BRANCH,
      },
    ],
  );
  assert.equal(startedAt, shop.head);
  assert.match(shop.staged("diff.patch"), /^\+poll\(\)$/m);
});

test("commits pushed since the checkout last fetched are reviewed too", async (t) => {
  const { shop, run, startedAt } = await review(t, { change: (shop) => shop.someonePushes() });
  assert.equal(run.result, "reviewed");
  assert.notEqual(shop.pushed(), shop.head);
  assert.equal(startedAt, shop.pushed());
});

test("fixes left on the local branch by an earlier dry run don't count", async (t) => {
  const { shop, run, startedAt } = await review(t, {
    change: (shop) => {
      shop.git("branch", BRANCH, `origin/${BRANCH}`);
      fix(shop);
    },
  });
  assert.deepEqual(run, { result: "reviewed", verdict: "good-as-is" });
  assert.equal(startedAt, shop.head);
});

test("a PR whose branch is checked out is refused, saying how to free it", async (t) => {
  const { run, asked, summary } = await review(t, {
    request: POST,
    change: (shop) => shop.git("checkout", "--quiet", BRANCH),
  });
  assert.ok(run.result === "refused", JSON.stringify(run));
  assert.match(run.reason, /^can't check out agent\/implement\/issue-7: .*git worktree remove/s);
  assert.deepEqual(asked, []);
  assert.partialDeepStrictEqual(summary, { outcome: "failure", posted: false });
});

test("a request without a repo is about the checkout's own", async (t) => {
  const { run, summary } = await review(t, { request: { ...DRY_RUN, repo: null } });
  assert.equal(run.result, "reviewed");
  assert.equal(summary?.repo, "acme/shop");
});

test("a request without a repo is refused when the checkout has no GitHub origin", async (t) => {
  const { shop, run, requests, summary } = await review(t, {
    request: { ...DRY_RUN, repo: null },
    change: (shop) => shop.git("remote", "remove", "origin"),
  });
  const reason = `the origin of ${shop.checkout} is not a GitHub repo: name the PR's repo with --repo owner/name`;
  assert.deepEqual(run, { result: "refused", reason });
  assert.deepEqual([requests, summary], [0, undefined]);
});

test("a PR of another repo than the checkout's is refused before GitHub is contacted", async (t) => {
  const { shop, run, requests, asked } = await review(t, {
    request: { ...DRY_RUN, repo: "acme/docs" },
  });
  const reason = `${shop.checkout} is not a checkout of acme/docs`;
  assert.deepEqual(run, { result: "refused", reason });
  assert.deepEqual([requests, asked], [0, []]);
});

test("a PR that can't be reviewed stops before the agent, and the run summary says why", async (t) => {
  const { shop, run, asked, summary } = await review(t, {
    request: POST,
    change: (shop) => {
      shop.pull.state = "closed";
    },
  });
  assert.deepEqual(run, { result: "refused", reason: "PR #9 is closed" });
  assert.deepEqual([asked, shop.comments], [[], []]);
  assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: "PR #9 is closed" });
});

test("a PR from a fork is refused before the agent", async (t) => {
  const { run, asked } = await review(t, {
    change: (shop) => {
      shop.pull.headRepo = "ada/shop";
    },
  });
  const reason = "PR #9 comes from a fork, so its fixes couldn't be pushed";
  assert.deepEqual(run, { result: "refused", reason });
  assert.deepEqual(asked, []);
});

test("a PR on top of another PR's branch is compared with that branch", async (t) => {
  const { shop } = await review(t, {
    change: (shop) => {
      shop.git("push", "--quiet", "origin", `${shop.head}:refs/heads/below`);
      shop.pull.baseBranch = "below";
      shop.someonePushes();
    },
  });
  assert.deepEqual(shop.staged("diff.patch").match(/^diff --git .*/gm), [
    "diff --git a/src/theirs.py b/src/theirs.py",
  ]);
});

test("a worktree whose folder is gone doesn't hold the PR's branch", async (t) => {
  const { run } = await review(t, {
    change: (shop) => {
      const folder = join(shop.checkout, "..", "gone");
      shop.git("branch", BRANCH, `origin/${BRANCH}`);
      shop.git("worktree", "add", "--quiet", folder, BRANCH);
      rmSync(folder, { recursive: true });
    },
  });
  assert.equal(run.result, "reviewed");
});

for (const request of [DRY_RUN, POST]) {
  test(`fixes to a protected path are refused in a ${request.kind}`, async (t) => {
    const { shop, run } = await review(t, {
      request,
      agent: ({ shop, answer }) => {
        shop.commit(BRANCH, { "ruff.toml": "x = 1\n" });
        return answer(FIXED);
      },
    });
    const reason = "the agent's commits touch protected paths: ruff.toml";
    assert.deepEqual(run, { result: "failed", reason });
    assert.equal(shop.pushed(), shop.head);
  });
}

test("a dry run also refuses changes the agent didn't commit", async (t) => {
  const { run } = await review(t, {
    agent: ({ answer }) => ({ ...answer(report()), uncommittedWorktree: "/srv/worktree" }),
  });
  assert.equal(run.result, "failed");
});

test("a PR that can't be read fails before the agent", async (t) => {
  const { run, asked } = await review(t, { change: (shop) => shop.refuse(/pulls/) });
  const reason = "can't read PR #9: 403 Resource not accessible";
  assert.deepEqual(run, { result: "failed", reason });
  assert.deepEqual(asked, []);
});

test("changes the agent didn't commit stop the review, saying where they are", async (t) => {
  const { shop, run, summary, transcript } = await review(t, {
    request: POST,
    agent: ({ answer }) => ({ ...answer(report()), uncommittedWorktree: "/srv/worktree" }),
  });
  const reason =
    "the agent left uncommitted changes in /srv/worktree, and every fix must be committed through the brakes";
  assert.deepEqual(run, { result: "failed", reason });
  assert.deepEqual(shop.comments, [
    `_The review run failed before posting a review: the agent left uncommitted changes. The PR was left as it is. ${LOCAL_LOG}_`,
  ]);
  assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: reason, posted: false });
  assert.equal(transcript, SESSION);
});

const EXITED = "claude-code exited with code 1:\nclaude: unrecognized model";
const SAID_BEFORE = '{"type":"assistant","message":{"id":"m1","content":[]}}';

for (const [how, lines, reason] of [
  ["crashes", [], EXITED],
  [
    "is refused by Anthropic",
    [
      SAID_BEFORE,
      '{"type":"result","subtype":"success","is_error":true,"result":"API Error: 401 Invalid bearer token"}',
    ],
    "API Error: 401 Invalid bearer token",
  ],
  [
    "reaches the turn limit",
    [
      '{"type":"result","subtype":"error_max_turns","is_error":true,"errors":["Reached maximum number of turns (250)"]}',
      SAID_BEFORE,
    ],
    "Reached maximum number of turns (250)",
  ],
] as const) {
  test(`an agent that ${how} fails the review, and a post leaves a note`, async (t) => {
    const { shop, run, printed, summary, transcript } = await review(t, {
      request: POST,
      agent: ({ say }) => {
        for (const line of lines) say(line);
        throw new Error(EXITED);
      },
    });
    assert.deepEqual(run, { result: "failed", reason: `the agent failed: ${reason}` });
    assert.deepEqual([printed, transcript], [[], undefined]);
    assert.deepEqual(shop.comments, [AGENT_FAILED]);
    assert.partialDeepStrictEqual(summary, {
      outcome: "failure",
      detail: `the agent failed: ${reason.replaceAll("\n", " ")}`,
      posted: false,
    });
  });
}

test("a post that crashes still leaves a note", async (t) => {
  let posted: string[] = [];
  const crash = review(t, {
    request: POST,
    change: (shop) => {
      posted = shop.comments;
    },
    print: () => {
      throw new Error("write EPIPE");
    },
  });
  await assert.rejects(crash, /write EPIPE/);
  assert.deepEqual(posted, [
    `_The review run failed before posting a review: the review's own code failed and nothing was published. The PR was left as it is. ${LOCAL_LOG}_`,
  ]);
});

test("a dry run that fails leaves no note", async (t) => {
  const { shop, run } = await review(t, {
    agent: () => {
      throw new Error("overloaded");
    },
  });
  assert.deepEqual(run, { result: "failed", reason: "the agent failed: overloaded" });
  assert.deepEqual(shop.comments, []);
});

test("an agent that fails says where its partial work is", async (t) => {
  const { run } = await review(t, {
    agent: () => {
      throw Object.assign(new Error("idle"), { preservedWorktreePath: "/srv/worktree" });
    },
  });
  const reason = "the agent failed: idle (its partial work is in /srv/worktree)";
  assert.deepEqual(run, { result: "failed", reason });
});

test("the review fails when the sandbox carries on after an agent error", async (t) => {
  const { run } = await review(t, {
    agent: ({ say, answer }) => {
      say('{"type":"result","is_error":true,"result":"API Error: 529 Overloaded"}');
      return answer(report());
    },
  });
  const reason = "the agent failed: API Error: 529 Overloaded";
  assert.deepEqual(run, { result: "failed", reason });
});

test("a post that stops part-way says so in the run summary", async (t) => {
  const { run, summary } = await review(t, {
    request: POST,
    change: (shop) => shop.refuse(/graphql.*mutation/),
  });
  const reason = "GitHub failed: Resource not accessible; already published: the review comment";
  assert.deepEqual(run, { result: "failed", reason });
  assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: reason, posted: true });
});

test("a run without a session is recorded without its transcript", async (t) => {
  const { run, summary, transcript } = await review(t, {
    agent: ({ answer }) => ({ ...answer(report()), sessionFile: null }),
  });
  assert.equal(run.result, "reviewed");
  assert.equal(summary?.tokens, undefined);
  assert.equal(transcript, undefined);
});

test("a run whose process exits half-way still leaves a failed run summary", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "review-killed-"));
  t.after(() => rmSync(folder, { recursive: true }));
  execFileSync("git", ["init", "--quiet", folder]);
  const origin = ["remote", "add", "origin", "https://github.com/acme/shop.git"];
  execFileSync("git", ["-C", folder, ...origin]);
  const script = join(folder, "killed.ts");
  const engine = new URL("../../interface.ts", import.meta.url).href;
  writeFileSync(
    script,
    `import { runReview } from ${JSON.stringify(engine)};
const [folder] = process.argv.slice(2);
await runReview(${JSON.stringify(DRY_RUN)}, {
  github: () => process.exit(130),
  claude: () => process.exit(1),
  print() {},
  checkout: folder,
  home: folder,
  settingsFile: folder + "/.env",
  localRunsFolder: folder + "/logs",
});
`,
  );
  const env = { ...process.env, ...TOKEN_IN_SHELL, ANTHROPIC_API_KEY: "", GH_TOKEN: "fake" };
  assert.throws(() => execFileSync(process.execPath, [script, folder], { stdio: "pipe", env }), {
    status: 130,
  });
  const files = readdirSync(join(folder, "logs"));
  assert.equal(files.length, 1);
  assert.partialDeepStrictEqual(
    JSON.parse(readFileSync(join(folder, "logs", files[0] ?? ""), "utf8")),
    { task: "review", outcome: "failure", detail: "exited with code 130", posted: false },
  );
});
