import { test } from "node:test";
import assert from "node:assert/strict";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ImplementStepEnd } from "../../interface.ts";
import { newIssue } from "../fakes/github.ts";
import {
  CLOUD_BRANCH,
  HOME,
  PR_URL,
  SUMMARY,
  aShopWithATicket,
  aShopWithWork,
  check,
  publish,
} from "./dsl.ts";

const REFUSED = "403 Resource not accessible by personal access token";
const RUN_LOG = "See this run's Actions logs.";

const failed = (detail: string, why: string, posted = false): ImplementStepEnd => ({
  result: "failed",
  outputs: {
    outcome: "failure",
    detail,
    posted,
    note: `_The implement run did not open a PR: ${why}. ${RUN_LOG}_`,
  },
});

test("work that can be published gives the commit to publish", async (t) => {
  const shop = aShopWithWork(t);
  const { end, printed } = await check(shop);
  assert.deepEqual(end, { result: "done", outputs: { head: shop.head } });
  assert.deepEqual(printed, []);
});

test("the named commit is checked, wherever the checkout is", async (t) => {
  const shop = aShopWithWork(t);
  const touching = shop.commit(CLOUD_BRANCH, { "ruff.toml": "x = 1\n" });
  shop.git("switch", "--quiet", "--detach", shop.base);
  const detail =
    "nothing was pushed, because the agent's commits touch the factory's protected paths: `ruff.toml`";
  assert.deepEqual((await check(shop, shop.base, touching)).end, failed(detail, detail));
  assert.deepEqual((await check(shop, shop.base, shop.head)).end, {
    result: "done",
    outputs: { head: shop.head },
  });
});

test("changes the agent didn't commit are refused", async (t) => {
  const shop = aShopWithWork(t);
  writeFileSync(join(shop.checkout, "new.py"), "new()\n");
  writeFileSync(join(shop.checkout, "src/poll.py"), "poll_once()\n");
  const { end, printed } = await check(shop);
  const detail =
    "the agent left uncommitted changes in the checkout (src/poll.py, new.py), and every change must be committed through the brakes";
  assert.deepEqual(end, failed(detail, "the agent left uncommitted changes"));
  assert.deepEqual(printed, [detail]);
});

test("an agent that made no commits is refused", async (t) => {
  const { end } = await check(aShopWithATicket(t));
  const detail = "the agent made no commits, so there is nothing to push";
  assert.deepEqual(end, failed(detail, detail));
});

for (const [what, files, did] of [
  [
    "protected paths",
    { "ruff.toml": "x = 1\n", ".github/x.yml": "x\n" },
    "touch the factory's protected paths: `.github/x.yml`, `ruff.toml`",
  ],
  [
    "a brake setting",
    { "pyproject.toml": "[tool.mypy]\nstrict = false\n" },
    "change brake settings in `pyproject.toml`: `tool.mypy.strict`",
  ],
  [
    "both",
    { "ruff.toml": "x = 1\n", "pyproject.toml": "[tool.mypy]\nstrict = false\n" },
    "touch the factory's protected paths: `ruff.toml` and change brake settings in `pyproject.toml`: `tool.mypy.strict`",
  ],
] as const) {
  test(`commits that change ${what} are refused, naming it`, async (t) => {
    const shop = aShopWithWork(t);
    shop.commit(CLOUD_BRANCH, files);
    const detail = `nothing was pushed, because the agent's commits ${did}`;
    assert.deepEqual((await check(shop)).end, failed(detail, detail));
  });
}

test("commits that can't be compared with their start are refused", async (t) => {
  const { end } = await check(aShopWithWork(t), "0".repeat(40));
  assert.match(
    String(end.outputs.detail),
    /^the protected-paths check could not run, so nothing was pushed: .*0{40}/,
  );
  assert.equal(
    end.outputs.note,
    `_The implement run did not open a PR: the protected-paths check could not run. ${RUN_LOG}_`,
  );
});

test("brake settings that can't be compared are refused", async (t) => {
  const shop = aShopWithWork(t);
  const broken = shop.commit(CLOUD_BRANCH, { "pyproject.toml": "[tool.mypy\n" });
  shop.commit(CLOUD_BRANCH, { "src/poll.py": "poll_once()\n" });
  const { end } = await check(shop, broken);
  const why = "the brake-settings check could not run";
  assert.equal(end.outputs.note, failed("", why).outputs.note);
});

test("a checkout that git can't read is refused", async (t) => {
  const shop = aShopWithWork(t);
  rmSync(join(shop.checkout, ".git"), { recursive: true });
  const { end } = await check(shop, shop.base, shop.head);
  assert.match(String(end.outputs.detail), /^can't read the agent's changes: .*not a git repo/);
});

test("a commit the checkout doesn't have is refused", async (t) => {
  const shop = aShopWithWork(t);
  const { end } = await check(shop, shop.base, "f".repeat(40));
  const why = "can't read the agent's commits";
  assert.ok(String(end.outputs.detail).startsWith(`${why}: `), String(end.outputs.detail));
  assert.equal(end.outputs.note, failed("", why).outputs.note);
});

test("the checked commit is pushed and opened as a draft PR that starts review", async (t) => {
  const shop = aShopWithWork(t);
  shop.commit(CLOUD_BRANCH, { "ruff.toml": "after_the_check = 1\n" });
  const { end, printed } = await publish(shop);
  assert.deepEqual(end, {
    result: "done",
    outputs: {
      outcome: "pr-opened",
      detail: PR_URL,
      posted: true,
      note: `Opened a draft PR: ${PR_URL}`,
    },
  });
  assert.deepEqual(printed, []);
  assert.equal(shop.pushed(CLOUD_BRANCH), shop.head);
  assert.partialDeepStrictEqual(shop.repository.pulls, [
    {
      branch: CLOUD_BRANCH,
      baseBranch: "main",
      title: "Implement #12: Poll once",
      body: `Finishes #12 (implemented via an agent:implement run).

${SUMMARY}

---
Draft — the commits went through the pre-commit brakes. Review before marking ready.`,
      draft: true,
    },
  ]);
  assert.deepEqual(shop.labelsOf(30), ["closes-ticket:12", "agent:review"]);
});

const MARKER = "<!-- factory:plan -->";
const PLAN_URL = "https://github.com/acme/shop/issues/12#issuecomment-12000";

for (const [left, plan, newline, says] of [
  ["later PRs", "- [ ] Read the config\n- [ ] Poll once", "\n", "Part of #12"],
  [
    "later PRs in a plan edited on the web",
    "- [ ] Read the config\n- [ ] Poll once",
    "\r\n",
    "Part of #12",
  ],
  ["only its last PR", "- [x] Read the config\n- [ ] Poll once", "\n", "Finishes #12"],
  ["every PR ticked", "- [x] Read the config\n- [x] Poll once", "\n", "Finishes #12"],
] as const) {
  test(`a ticket with ${left} gets a PR that says ${says}`, async (t) => {
    const shop = aShopWithWork(t);
    const comment = `${MARKER}\n## PRs \n\n${plan}\n\n## Notes\n\n- [ ] Retries\n`;
    shop.ticket.comments = [comment.replaceAll("\n", newline)];
    await publish(shop);
    assert.ok(shop.repository.pulls[0]?.body?.startsWith(`${says} (implemented via`));
    const label = says.startsWith("Part of") ? "part-of-ticket:12" : "closes-ticket:12";
    assert.deepEqual(shop.labelsOf(30), [label, "agent:review"]);
  });
}

const PLANNED = (plan: string) =>
  `${SUMMARY}\n\n## Plan progress\n\nReads the config.\n\n## PRs\n\n${plan}\n`;

function publishPlanned(shop: ReturnType<typeof aShopWithWork>, plan: string) {
  const file = join(shop.root, "planned.md");
  writeFileSync(file, PLANNED(plan));
  return publish(shop, file);
}

test("a first run writes its plan as a comment on the ticket, and its PR links to it", async (t) => {
  const shop = aShopWithWork(t);
  await publishPlanned(shop, "- [ ] Read the config\n- [ ] Poll once");
  assert.equal(shop.ticket.body, "Skip the repeats.");
  assert.deepEqual(shop.ticket.comments, [
    `${MARKER}\n## PRs\n\n- [ ] Read the config\n- [ ] Poll once\n`,
  ]);
  assert.equal(
    shop.repository.pulls[0]?.body,
    `Part of #12 (implemented via an agent:implement run).

${SUMMARY}

## Plan progress

[The ticket's plan](${PLAN_URL})

Reads the config.

---
Draft — the commits went through the pre-commit brakes. Review before marking ready.`,
  );
});

test("a later run's plan replaces the items left and keeps the ticked ones", async (t) => {
  const shop = aShopWithWork(t);
  const plan = (trailing: string, left: string) =>
    `${MARKER}\n## PRs\n\n- [x] Read the config (#5)${trailing}\n${left}\n`;
  shop.ticket.comments = ["Looks good.", plan("  ", "- [ ] Poll once")];
  await publishPlanned(shop, "- [x] Read (#5)\n- [ ] Poll one repo  \n- [ ] Poll the rest");
  assert.deepEqual(shop.ticket.comments, [
    "Looks good.",
    plan("", "- [ ] Poll one repo\n- [ ] Poll the rest"),
  ]);
  assert.match(shop.repository.pulls[0]?.body ?? "", /issuecomment-12001\)$/m);
});

test("a re-plan keeps the rest of a plan edited by hand", async (t) => {
  const shop = aShopWithWork(t);
  const plan = (left: string) =>
    `${MARKER}\nWhy: two modules.\n\n## PRs\n\n- [x] Read the config (#5)\n${left}\n\n## Notes\n\nAsk Ana.\n`;
  shop.ticket.comments = [plan("- [ ] Poll once")];
  await publishPlanned(shop, "- [ ] Poll one repo\n- [ ] Poll the rest");
  assert.deepEqual(shop.ticket.comments, [plan("- [ ] Poll one repo\n- [ ] Poll the rest")]);
});

test("a run whose PR body plans nothing leaves the plan and still links to it", async (t) => {
  const shop = aShopWithWork(t);
  const plan = `${MARKER}\n## PRs\n\n- [x] Read the config (#5)\n- [ ] Poll once\n`;
  shop.ticket.comments = [plan];
  await publish(shop);
  assert.deepEqual(shop.ticket.comments, [plan]);
  assert.ok(!shop.github.writes.some(({ did }) => did.startsWith("rewrote a comment")));
  assert.match(shop.repository.pulls[0]?.body ?? "", /^Finishes #12 /);
  assert.match(shop.repository.pulls[0]?.body ?? "", /^## Plan progress\n\n\[The ticket's plan\]/m);
});

test("a plan posted by someone outside the repo is not the ticket's plan", async (t) => {
  const shop = aShopWithWork(t);
  shop.ticket.peopleSay = [`${MARKER}\n## PRs\n\n- [ ] Read the config\n- [ ] Poll once\n`];
  await publish(shop);
  assert.deepEqual(shop.ticket.comments, []);
  assert.match(shop.repository.pulls[0]?.body ?? "", /^Finishes #12 /);
});

const VIEWS = (flow: string) =>
  `### Data flow\n\n\`\`\`mermaid\nflowchart LR\n  ${flow}\n\`\`\`\n\n### Files\n\n\`\`\`text\n+ src/poll.py  polls once\n\`\`\``;

test("a plan's views go into the plan with its items", async (t) => {
  const shop = aShopWithWork(t);
  await publishPlanned(shop, `- [ ] Read the config\n- [ ] Poll once\n\n${VIEWS("a --> b")}`);
  assert.deepEqual(shop.ticket.comments, [
    `${MARKER}\n## PRs\n\n- [ ] Read the config\n- [ ] Poll once\n\n${VIEWS("a --> b")}\n`,
  ]);
  assert.ok(!shop.repository.pulls[0]?.body?.includes("flowchart"));
});

for (const [given, kept] of [
  ["", "a --> b"],
  ["c --> d", "c --> d"],
] as const) {
  test(`a re-plan ${given ? "with new views replaces them" : "without views keeps the plan's"}`, async (t) => {
    const shop = aShopWithWork(t);
    shop.ticket.comments = [
      `${MARKER}\n## PRs\n\n- [x] Read the config (#5)\n- [ ] Poll once\n\n${VIEWS("a --> b")}\n`,
    ];
    await publishPlanned(
      shop,
      `- [ ] Poll one repo\n- [ ] Poll the rest${given && `\n\n${VIEWS(given)}`}`,
    );
    assert.deepEqual(shop.ticket.comments, [
      `${MARKER}\n## PRs\n\n- [x] Read the config (#5)\n- [ ] Poll one repo\n- [ ] Poll the rest\n\n${VIEWS(kept)}\n`,
    ]);
  });
}

test("a plan after an example of one in the PR body is the one written", async (t) => {
  const shop = aShopWithWork(t);
  const example = "```markdown\n## PRs\n\n- [ ] An example\n- [ ] Another\n```";
  const file = join(shop.root, "planned.md");
  writeFileSync(
    file,
    `${SUMMARY}\n\n${example}\n\n## PRs\n\n- [ ] Read the config\n- [ ] Poll once\n`,
  );
  await publish(shop, file);
  assert.deepEqual(shop.ticket.comments, [
    `${MARKER}\n## PRs\n\n- [ ] Read the config\n- [ ] Poll once\n`,
  ]);
  assert.ok(shop.repository.pulls[0]?.body?.includes(example));
});

test("a plan of one PR writes no plan", async (t) => {
  const shop = aShopWithWork(t);
  await publishPlanned(shop, "- [ ] Poll once");
  assert.deepEqual(shop.ticket.comments, []);
  const body = shop.repository.pulls[0]?.body ?? "";
  assert.ok(body.startsWith("Finishes #12 (implemented via"));
  assert.ok(!body.includes("## PRs") && !body.includes("The ticket's plan"));
});

test("a re-plan keeps an item ticked by hand with a capital X", async (t) => {
  const shop = aShopWithWork(t);
  shop.ticket.comments = [`${MARKER}\n## PRs\n\n- [X] Read the config (#5)\n- [ ] Poll once\n`];
  await publishPlanned(shop, "- [ ] Poll one repo\n- [ ] Poll the rest");
  assert.deepEqual(shop.ticket.comments, [
    `${MARKER}\n## PRs\n\n- [X] Read the config (#5)\n- [ ] Poll one repo\n- [ ] Poll the rest\n`,
  ]);
});

test("a plan of one item left closes the ticket", async (t) => {
  const shop = aShopWithWork(t);
  shop.ticket.comments = [
    `${MARKER}\n## PRs\n\n- [x] Read the config (#5)\n- [ ] Poll once\n- [ ] Poll twice\n`,
  ];
  await publishPlanned(shop, "- [ ] Poll once and twice");
  assert.deepEqual(shop.ticket.comments, [
    `${MARKER}\n## PRs\n\n- [x] Read the config (#5)\n- [ ] Poll once and twice\n`,
  ]);
  assert.ok(shop.repository.pulls[0]?.body?.startsWith("Finishes #12 (implemented via"));
});

test("a plan that can't be written opens no PR", async (t) => {
  const shop = aShopWithWork(t);
  shop.github.failures = [null, null, "refused"];
  const { end } = await publishPlanned(shop, "- [ ] Read the config\n- [ ] Poll once");
  const detail = `can't write the plan: ${REFUSED}; already done: nothing`;
  assert.deepEqual(end, failed(detail, "can't write the plan"));
  assert.deepEqual([shop.pushed(CLOUD_BRANCH), shop.repository.pulls], [undefined, []]);
});

test("a ticket whose comments can't be read opens no PR", async (t) => {
  const shop = aShopWithWork(t);
  shop.github.failures = [null, "refused"];
  const { end } = await publish(shop);
  const why = "can't read the comments on #12";
  assert.deepEqual(end, failed(`${why}: ${REFUSED}`, why));
});

test("a marked comment with no PRs yet becomes the plan", async (t) => {
  const shop = aShopWithWork(t);
  shop.ticket.comments = [`${MARKER}\nPlanning soon.\n`];
  await publishPlanned(shop, "- [ ] Read the config\n- [ ] Poll once");
  assert.deepEqual(shop.ticket.comments, [
    `${MARKER}\n## PRs\n\n- [ ] Read the config\n- [ ] Poll once\n`,
  ]);
});

test("a ticket that is gone opens no PR", async (t) => {
  const shop = aShopWithWork(t);
  shop.github.issues.splice(shop.github.issues.indexOf(shop.ticket), 1);
  const { end } = await publish(shop);
  const detail = "ticket #12 was not found in acme/shop";
  assert.deepEqual(end, failed(detail, detail));
  assert.deepEqual([shop.pushed(CLOUD_BRANCH), shop.repository.pulls], [undefined, []]);
});

test("the branch goes to the ticket's repo, whatever the checkout's origin became", async (t) => {
  const shop = aShopWithWork(t);
  shop.git("remote", "set-url", "origin", "git@github.com:mallory/shop.git");
  assert.equal((await publish(shop)).end.result, "done");
  assert.equal(shop.pushed(CLOUD_BRANCH), shop.head);
});

test("a branch with an open PR gets the new commits and keeps the PR", async (t) => {
  const shop = aShopWithWork(t);
  shop.repository.pulls.push(
    {
      number: 8,
      branch: CLOUD_BRANCH,
      headRepo: "ada/shop",
      state: "open",
      closedAt: null,
      merged: false,
    },
    { number: 9, branch: CLOUD_BRANCH, state: "open", closedAt: null, merged: false },
  );
  shop.github.issues.push(newIssue({ repo: "acme/shop", number: 9, title: "" }));
  const { end } = await publish(shop);
  assert.equal(end.outputs.detail, "https://github.com/acme/shop/pull/9");
  assert.deepEqual(
    [shop.repository.pulls.length, shop.labelsOf(9)],
    [2, ["closes-ticket:12", "agent:review"]],
  );
});

for (const [plan, was, is] of [
  ["- [ ] Read the config\n- [ ] Poll once", "closes-ticket:12", "part-of-ticket:12"],
  ["- [x] Read the config (#5)\n- [ ] Poll once", "part-of-ticket:12", "closes-ticket:12"],
] as const) {
  test(`a reused PR labelled ${was} is relabelled ${is}`, async (t) => {
    const shop = aShopWithWork(t);
    shop.ticket.comments = [`${MARKER}\n## PRs\n\n${plan}\n`];
    shop.repository.pulls.push({
      number: 9,
      branch: CLOUD_BRANCH,
      state: "open",
      closedAt: null,
      merged: false,
    });
    shop.github.issues.push(newIssue({ repo: "acme/shop", number: 9, title: "", labels: [was] }));
    await publish(shop);
    assert.deepEqual(shop.labelsOf(9), [is, "agent:review"]);
  });
}

test("a branch that moved on is never overwritten", async (t) => {
  const shop = aShopWithWork(t);
  shop.git("push", "--quiet", "origin", `${shop.base}:refs/heads/${CLOUD_BRANCH}`);
  const theirs = shop.someonePushes(CLOUD_BRANCH);
  const { end } = await publish(shop);
  assert.match(
    String(end.outputs.detail),
    /^can't push the branch: .*rejected.*; already done: nothing$/,
  );
  assert.equal(end.outputs.note, failed("", "can't push the branch").outputs.note);
  assert.equal(shop.pushed(CLOUD_BRANCH), theirs);
  assert.deepEqual(shop.repository.pulls, []);
});

for (const [does, failures, reason] of [
  ["look for an open PR", [null, null, "refused"], REFUSED],
  ["open the draft PR", [null, null, null, "refused"], REFUSED],
  [
    "open the draft PR",
    [null, null, null, "timeout"],
    "504 Gateway Timeout (it may have worked anyway)",
  ],
] as const) {
  test(`a step that can't ${does} (${reason}) says that the branch is pushed`, async (t) => {
    const shop = aShopWithWork(t);
    shop.github.failures = [...failures];
    const { end } = await publish(shop);
    const detail = `can't ${does}: ${reason}; already done: push the branch`;
    assert.deepEqual(end, failed(detail, `can't ${does}`, true));
    assert.equal(shop.pushed(CLOUD_BRANCH), shop.head);
    assert.deepEqual(shop.repository.pulls, []);
  });
}

test("a PR is still opened when the network fails before GitHub gets the request", async (t) => {
  const shop = aShopWithWork(t);
  shop.github.failures = ["dropped", "unreachable", null, "connection-refused"];
  assert.equal((await publish(shop)).end.outputs.detail, PR_URL);
  assert.equal(shop.repository.pulls.length, 1);
});

test("a PR whose review can't start is linked, saying what to do", async (t) => {
  const shop = aShopWithWork(t);
  shop.repository.pulls.push({
    number: 9,
    branch: CLOUD_BRANCH,
    state: "open",
    closedAt: null,
    merged: false,
  });
  shop.github.issues.push(newIssue({ repo: "acme/shop", number: 9, title: "" }));
  shop.github.refusedLabel = "agent:review";
  const { end } = await publish(shop);
  const url = "https://github.com/acme/shop/pull/9";
  assert.deepEqual(end, {
    result: "failed",
    outputs: {
      outcome: "failure",
      detail: `can't start review: 403 Resource not accessible; already done: push the branch, reuse the draft PR ${url}`,
      posted: true,
      note: `Opened a draft PR: ${url}. Its review did not start: add the \`agent:review\` label by hand.`,
    },
  });
});

test("nothing is pushed when the agent's summary can't be read", async (t) => {
  const shop = aShopWithWork(t);
  const { end } = await publish(shop, "/no/such/summary.md");
  assert.match(String(end.outputs.detail), /^can't read the agent's summary: ENOENT/);
  assert.equal(end.outputs.note, failed("", "can't read the agent's summary").outputs.note);
  assert.equal(shop.pushed(CLOUD_BRANCH), undefined);
});

for (const place of ["checkout", "home"] as const) {
  test(`a reason that names a path in the ${place} reaches only the log`, async (t) => {
    const shop = aShopWithWork(t);
    const file = `${place === "home" ? HOME : shop.checkout}/x`;
    shop.git("config", "url.git@github.com:.insteadOf", "git@example.invalid:");
    shop.git("config", `url.${file}/.insteadOf`, "https://github.com/");
    const { end, printed } = await publish(shop);
    assert.equal(end.outputs.detail, "the implement run failed: see the run log");
    assert.equal(end.outputs.note, failed("", "can't push the branch").outputs.note);
    assert.equal(printed.length, 1);
    assert.ok(printed[0]?.includes(file), printed[0]);
  });
}
