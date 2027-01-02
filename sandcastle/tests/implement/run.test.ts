import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { newIssue } from "../fakes/github.ts";
import { PR_URL, SUMMARY } from "./dsl.ts";
import { BRANCH, DRY_RUN, POST, SESSION, TOKEN_IN_SHELL, build, implement } from "./run-dsl.ts";

const RECORDED = {
  schema_version: 1,
  task: "implement",
  runner: "local",
  repo: "acme/shop",
  target: { kind: "issue", number: 12 },
  model: "claude-opus-5-6",
  tokens: { input: 5, output: 7, cache_read: 0, cache_creation: 0 },
};

const BODY = `Finishes #12 (implemented via a local sandcastle implement run).

${SUMMARY}

---
Draft — the commits went through the pre-commit brakes inside the Seatbelt sandbox. Review before marking ready.

<sub>— local sandcastle implement runner (coexisting pilot)</sub>`;

const withoutTimes = (summary: Record<string, unknown> | undefined): object => {
  const { started_at: _start, duration_ms: _duration, ...rest } = summary ?? {};
  return rest;
};

test("a dry run prints the plan and leaves the commits on a local branch", async (t) => {
  const { shop, run, printed, logged, summary, transcript } = await implement(t);
  assert.deepEqual(run, { result: "committed", branch: BRANCH });
  const head = shop.git("rev-parse", BRANCH);
  assert.notEqual(head, shop.base);
  assert.deepEqual(printed, [
    `
===== IMPLEMENT PLAN (issue #12) =====

Branch:  ${BRANCH}  (at ${head.slice(0, 8)})
PR:      draft, base main, title "Implement #12: Poll once"
Labels:  closes-ticket:12 + sf:local + agent:review  (on the PR)

----- PR body -----
${BODY}
-------------------
`,
  ]);
  assert.deepEqual([shop.pushed(BRANCH), shop.repository.pulls], [undefined, []]);
  assert.deepEqual(withoutTimes(summary), {
    ...RECORDED,
    outcome: "committed",
    detail: BRANCH,
    posted: false,
  });
  assert.equal(transcript, SESSION);
  assert.equal(logged.length, 1);
  assert.match(logged[0] ?? "", /^\[implement\] run summary: .*run-implement-12-.*\.json$/);
});

test("a post pushes the commits, opens a draft PR and hands it to the local review", async (t) => {
  const { shop, run, printed, summary } = await implement(t, { request: POST });
  assert.deepEqual(run, { result: "pr-opened", url: PR_URL });
  assert.equal(printed.length, 1);
  assert.equal(shop.pushed(BRANCH), shop.git("rev-parse", BRANCH));
  assert.equal(shop.repository.pulls.length, 1);
  assert.partialDeepStrictEqual(shop.repository.pulls[0], {
    branch: BRANCH,
    baseBranch: "main",
    title: "Implement #12: Poll once",
    body: BODY,
    draft: true,
  });
  assert.deepEqual(shop.labelsOf(30), ["closes-ticket:12", "sf:local", "agent:review"]);
  assert.partialDeepStrictEqual(summary, { outcome: "pr-opened", detail: PR_URL, posted: true });
});

test("a post for a ticket with later PRs opens a PR that says Part of the ticket", async (t) => {
  const { shop } = await implement(t, {
    request: POST,
    change: (ready) => {
      ready.ticket.comments = [
        "<!-- factory:plan -->\n## PRs\n\n- [ ] Read the config\n- [ ] Poll once\n",
      ];
    },
  });
  assert.ok(shop.repository.pulls[0]?.body?.startsWith("Part of #12 (implemented via"));
  assert.deepEqual(shop.labelsOf(30), ["part-of-ticket:12", "sf:local", "agent:review"]);
});

test("a post writes the agent's plan into the ticket before its PR says Part of it", async (t) => {
  const plan = "## PRs\n\n- [ ] Read the config\n- [ ] Poll once\n";
  const { shop } = await implement(t, {
    request: POST,
    change: (ready) => {
      ready.ticket.body = "Poll it.";
    },
    agent: ({ shop: ready, answer }) => {
      build(ready);
      return answer(`${SUMMARY}\n\n${plan}`);
    },
  });
  assert.equal(shop.ticket.body, "Poll it.");
  assert.deepEqual(shop.ticket.comments, [`<!-- factory:plan -->\n${plan}`]);
  const body = shop.repository.pulls[0]?.body ?? "";
  assert.ok(body.startsWith("Part of #12 (implemented via"));
  assert.ok(!body.includes("## PRs"));
  assert.match(
    body,
    /^## Plan progress\n\n\[The ticket's plan\]\(https:\/\/github\.com\/acme\/shop\/issues\/12#issuecomment-12000\)$/m,
  );
});

test("a dry run shows the agent's plan in its PR and leaves the ticket as it was", async (t) => {
  const { shop, printed } = await implement(t, {
    change: (ready) => {
      ready.ticket.body = "Poll it.";
    },
    agent: ({ shop: ready, answer }) => {
      build(ready);
      return answer(`${SUMMARY}\n\n## PRs\n\n- [ ] Read the config\n- [ ] Poll once\n`);
    },
  });
  assert.equal(shop.ticket.body, "Poll it.");
  assert.deepEqual(shop.ticket.comments, []);
  assert.match(printed.join("\n"), /^Part of #12 /m);
  assert.match(
    printed.join("\n"),
    /^\[The ticket's plan\]\(\(the plan comment a post writes\)\)$/m,
  );
});

test("the agent gets the ticket, implement's settings and a branch that starts at main", async (t) => {
  const { shop, asked, startedAt, staged } = await implement(t);
  assert.deepEqual(
    asked.map(({ sandbox: _sandbox, skillsFolder: _skills, ...settings }) => settings),
    [
      {
        model: "claude-opus-5-6",
        permissionMode: "acceptEdits",
        allowedTools: ["Read", "Grep", "Glob", "Edit", "Write", "Bash", "Skill"],
        deniedTools: ["WebFetch", "WebSearch"],
        maxTurns: 250,
        credential: { kind: "subscription-token", token: "shell-token" },
        branch: BRANCH,
      },
    ],
  );
  assert.equal(startedAt, shop.base);
  assert.equal(staged, "# Ticket #12\n\n## Title\nPoll once\n\n## Body\nSkip the repeats.\n");
});

test("the work starts at origin's main, whatever the checkout is on", async (t) => {
  let latest = "";
  const { shop, run, startedAt } = await implement(t, {
    request: POST,
    change: (shop) => {
      latest = shop.someonePushes("main");
      shop.git("checkout", "--quiet", "-b", "wip");
      shop.commit("wip", { "ruff.toml": "mine = 1\n" });
    },
  });
  assert.equal(run.result, "pr-opened");
  assert.equal(startedAt, latest);
  assert.equal(shop.git("branch", "--show-current"), "wip");
});

test("a second run replaces the branch and reuses its open PR", async (t) => {
  let first = "";
  const { shop, run } = await implement(t, {
    request: POST,
    change: (shop) => {
      mkdirSync(join(shop.checkout, ".factory"));
      shop.git("branch", BRANCH, shop.base);
      first = shop.commit(BRANCH, { "src/old.py": "old()\n" });
      shop.git("push", "--quiet", "origin", BRANCH);
      shop.repository.pulls.push(
        { number: 8, branch: "other", state: "open", closedAt: null, merged: false },
        { number: 9, branch: BRANCH, state: "open", closedAt: null, merged: false, body: "Mine." },
      );
      shop.github.issues.push(newIssue({ repo: "acme/shop", number: 9, title: "" }));
    },
  });
  assert.deepEqual(run, { result: "pr-opened", url: "https://github.com/acme/shop/pull/9" });
  assert.equal(shop.pushed(BRANCH), shop.git("rev-parse", BRANCH));
  assert.notEqual(shop.pushed(BRANCH), first);
  assert.equal(shop.git("rev-parse", `${BRANCH}~1`), shop.base);
  assert.deepEqual([shop.repository.pulls.length, shop.repository.pulls[1]?.body], [2, "Mine."]);
  assert.deepEqual(shop.labelsOf(9), ["closes-ticket:12", "sf:local", "agent:review"]);
});

test("a second run doesn't push over commits it has not seen", async (t) => {
  let theirs = "";
  const { shop, run, summary } = await implement(t, {
    request: POST,
    change: (shop) => {
      shop.git("push", "--quiet", "origin", `${shop.base}:refs/heads/${BRANCH}`);
      theirs = shop.someonePushes(BRANCH);
    },
  });
  assert.ok(run.result === "failed", JSON.stringify(run));
  assert.match(run.reason, /^can't push the branch: .*stale info.*; already done: nothing$/s);
  assert.equal(shop.pushed(BRANCH), theirs);
  assert.deepEqual(shop.repository.pulls, []);
  assert.partialDeepStrictEqual(summary, { outcome: "failure", posted: false });
});

test("a branch that an earlier run's worktree still holds is refused, saying how to free it", async (t) => {
  const { run, asked, summary } = await implement(t, {
    change: (shop) => {
      shop.git("worktree", "add", "--quiet", "-b", BRANCH, join(shop.root, "left"));
    },
  });
  assert.ok(run.result === "refused", JSON.stringify(run));
  assert.match(
    run.reason,
    /^can't start sandcastle-implement\/issue-12 again: .*left.*git worktree remove --force/s,
  );
  assert.deepEqual(asked, []);
  assert.partialDeepStrictEqual(summary, { outcome: "failure", posted: false });
});

test("a request without a repo is about the checkout's own", async (t) => {
  const { run, summary } = await implement(t, { request: { ...DRY_RUN, repo: null } });
  assert.equal(run.result, "committed");
  assert.equal(summary?.repo, "acme/shop");
});

test("a request without a repo is refused when the checkout has no GitHub origin", async (t) => {
  const { shop, run, requests, summary } = await implement(t, {
    request: { ...DRY_RUN, repo: null },
    change: (shop) => {
      shop.git("remote", "remove", "origin");
    },
  });
  const reason = `the origin of ${shop.checkout} is not a GitHub repo: name the ticket's repo with --repo owner/name`;
  assert.deepEqual(run, { result: "refused", reason });
  assert.deepEqual([requests, summary], [0, undefined]);
});

test("a ticket of another repo than the checkout's is refused before GitHub is contacted", async (t) => {
  const { shop, run, requests, asked } = await implement(t, {
    request: { ...DRY_RUN, repo: "acme/docs" },
  });
  const reason = `${shop.checkout} is not a checkout of acme/docs`;
  assert.deepEqual(run, { result: "refused", reason });
  assert.deepEqual([requests, asked], [0, []]);
});

for (const [what, change, reason] of [
  ["that doesn't exist", { number: 13 }, "ticket #12 was not found in acme/shop"],
  ["that is really a PR", { isPullRequest: true }, "#12 is a PR, not a ticket"],
  ["that is closed", { state: "closed" }, "ticket #12 is closed"],
  [
    "with open blockers",
    {
      blockers: [
        { repo: "acme/shop", number: 5 },
        { repo: "acme/docs", number: 6 },
      ],
    },
    "ticket #12 is blocked by acme/shop#5, acme/docs#6",
  ],
] as const) {
  test(`a ticket ${what} is refused before the agent runs`, async (t) => {
    const { run, asked, summary } = await implement(t, {
      request: POST,
      change: ({ github, ticket }) => {
        github.issues.push(
          newIssue({ repo: "acme/shop", number: 5, title: "First" }),
          newIssue({ repo: "acme/docs", number: 6, title: "Second" }),
        );
        Object.assign(ticket, change);
      },
    });
    assert.deepEqual(run, { result: "refused", reason });
    assert.deepEqual(asked, []);
    assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: reason, posted: false });
  });
}

const REFUSED = "403 Resource not accessible by personal access token";

for (const [what, failures, reason] of [
  ["ticket", ["refused"], `can't read ticket #12: ${REFUSED}`],
  ["ticket's blockers", [null, "refused"], `can't read the blockers of ticket #12: ${REFUSED}`],
] as const) {
  test(`the run fails before the agent when the ${what} can't be read`, async (t) => {
    const { run, asked } = await implement(t, {
      change: ({ github }) => {
        github.failures = [...failures];
      },
    });
    assert.deepEqual(run, { result: "failed", reason });
    assert.deepEqual(asked, []);
  });
}

test("the run fails before the agent when main can't be fetched", async (t) => {
  const { run, asked } = await implement(t, {
    change: (shop) => rmSync(join(shop.root, "acme"), { recursive: true }),
  });
  assert.ok(run.result === "failed", JSON.stringify(run));
  assert.match(run.reason, /^can't read the main branch: ./);
  assert.deepEqual(asked, []);
});

for (const request of [DRY_RUN, POST]) {
  test(`a ${request.kind} whose commits touch a protected path is refused, naming it`, async (t) => {
    const { shop, run, printed, summary } = await implement(t, {
      request,
      agent: ({ shop, answer }) => {
        shop.commit(BRANCH, { "ruff.toml": "x = 1\n" });
        return answer();
      },
    });
    const reason =
      "nothing was pushed, because the agent's commits touch the factory's protected paths: `ruff.toml`";
    assert.deepEqual(run, { result: "failed", reason });
    assert.deepEqual([shop.pushed(BRANCH), printed], [undefined, []]);
    assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: reason, posted: false });
  });
}

test("a run whose brake settings can't be compared fails, and nothing is pushed", async (t) => {
  const { shop, run } = await implement(t, {
    request: POST,
    change: (shop) => {
      shop.commit("main", { "pyproject.toml": "[tool.mypy\n" });
      shop.git("push", "--quiet", "origin", "main");
    },
  });
  assert.ok(run.result === "failed", JSON.stringify(run));
  assert.match(run.reason, /^the brake-settings check could not run, so nothing was pushed: ./);
  assert.equal(shop.pushed(BRANCH), undefined);
});

test("a run whose brake-settings check names paths and then dies fails, and nothing is pushed", async (t) => {
  const bin = mkdtempSync(join(tmpdir(), "dying-uv-"));
  const path = process.env.PATH;
  t.after(() => {
    process.env.PATH = path;
    rmSync(bin, { recursive: true });
  });
  const uv = "#!/bin/sh\necho ruff.toml\necho 'uv died' >&2\nexit 2\n";
  writeFileSync(join(bin, "uv"), uv, { mode: 0o755 });
  process.env.PATH = `${bin}${delimiter}${path}`;
  const { shop, run } = await implement(t, { request: POST });
  assert.deepEqual(run, {
    result: "failed",
    reason: "the brake-settings check could not run, so nothing was pushed: uv died",
  });
  assert.equal(shop.pushed(BRANCH), undefined);
});

test("a run whose branch is gone fails", async (t) => {
  const { run } = await implement(t, {
    agent: ({ shop, answer }) => {
      shop.git("branch", "--quiet", "--delete", "--force", BRANCH);
      return answer();
    },
  });
  assert.ok(run.result === "failed", JSON.stringify(run));
  assert.match(run.reason, /^can't read the agent's commits: ./);
});

test("a crash of implement's own code is not taken for a stop", async (t) => {
  const crash = implement(t, {
    print: () => {
      throw new Error("write EPIPE");
    },
  });
  await assert.rejects(crash, /write EPIPE/);
});

test("a run without commits fails", async (t) => {
  const { run } = await implement(t, { request: POST, agent: ({ answer }) => answer() });
  const reason = "the agent made no commits, so there is nothing to push";
  assert.deepEqual(run, { result: "failed", reason });
});

test("changes the agent didn't commit stop the run, saying where they are", async (t) => {
  const { shop, run, transcript } = await implement(t, {
    request: POST,
    agent: ({ shop, answer }) => {
      build(shop);
      return { ...answer(), uncommittedWorktree: "/srv/worktree" };
    },
  });
  const reason =
    "the agent left uncommitted changes in /srv/worktree, and every change must be committed through the brakes";
  assert.deepEqual(run, { result: "failed", reason });
  assert.equal(shop.pushed(BRANCH), undefined);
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
  test(`an agent that ${how} fails the run, and nothing is pushed`, async (t) => {
    const { shop, run, printed, summary, transcript } = await implement(t, {
      request: POST,
      agent: ({ shop, say }) => {
        build(shop);
        for (const line of lines) say(line);
        throw new Error(EXITED);
      },
    });
    assert.deepEqual(run, { result: "failed", reason: `the agent failed: ${reason}` });
    assert.deepEqual([printed, transcript, shop.pushed(BRANCH)], [[], undefined, undefined]);
    assert.partialDeepStrictEqual(summary, {
      outcome: "failure",
      detail: `the agent failed: ${reason.replaceAll("\n", " ")}`,
      posted: false,
    });
  });
}

test("an agent that fails says where its partial work is", async (t) => {
  const { run } = await implement(t, {
    agent: () => {
      throw Object.assign(new Error("idle"), { preservedWorktreePath: "/srv/worktree" });
    },
  });
  const reason = "the agent failed: idle (its partial work is in /srv/worktree)";
  assert.deepEqual(run, { result: "failed", reason });
});

test("an agent that fails without partial work only says why", async (t) => {
  const { run } = await implement(t, {
    agent: () => {
      throw new Error("overloaded");
    },
  });
  assert.deepEqual(run, { result: "failed", reason: "the agent failed: overloaded" });
});

test("the run fails when the sandbox carries on after an agent error", async (t) => {
  const { run, transcript } = await implement(t, {
    agent: ({ shop, say, answer }) => {
      build(shop);
      say('{"type":"result","is_error":true,"result":"API Error: 529 Overloaded"}');
      return { ...answer(), uncommittedWorktree: "/srv/worktree" };
    },
  });
  const reason =
    "the agent failed: API Error: 529 Overloaded (its partial work is in /srv/worktree)";
  assert.deepEqual(run, { result: "failed", reason });
  assert.equal(transcript, SESSION);
});

test("a post that stops part-way says what was already done", async (t) => {
  const { run, summary } = await implement(t, {
    request: POST,
    change: ({ github }) => {
      github.refusedLabel = "agent:review";
    },
  });
  const reason = `can't start review: 403 Resource not accessible; already done: push the branch, open the draft PR ${PR_URL}`;
  assert.deepEqual(run, { result: "failed", reason });
  assert.partialDeepStrictEqual(summary, { outcome: "failure", detail: reason, posted: true });
});

test("a run without a session is recorded without its transcript", async (t) => {
  const { run, summary, transcript } = await implement(t, {
    agent: ({ shop, answer }) => {
      build(shop);
      return { ...answer(), sessionFile: null };
    },
  });
  assert.equal(run.result, "committed");
  assert.equal(summary?.tokens, undefined);
  assert.equal(transcript, undefined);
});

test("a run whose process exits half-way still leaves a failed run summary", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "implement-killed-"));
  t.after(() => rmSync(folder, { recursive: true }));
  execFileSync("git", ["init", "--quiet", folder]);
  const origin = ["remote", "add", "origin", "https://github.com/acme/shop.git"];
  execFileSync("git", ["-C", folder, ...origin]);
  const script = join(folder, "killed.ts");
  const engine = new URL("../../interface.ts", import.meta.url).href;
  writeFileSync(
    script,
    `import { runImplement } from ${JSON.stringify(engine)};
const [folder] = process.argv.slice(2);
await runImplement(${JSON.stringify(DRY_RUN)}, {
  github: () => process.exit(130),
  claude: () => process.exit(1),
  print() {},
  checkout: folder,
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
    { task: "implement", outcome: "failure", detail: "exited with code 130", posted: false },
  );
});
