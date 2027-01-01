import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exploreJsonSchema, runExploreStep } from "../../interface.ts";
import type { AcceptedExploreStep, ExploreStepEnd } from "../../interface.ts";
import { newIssue } from "../fakes/github.ts";
import { HOME, NOW, TICKET, newWorkspace, reporting } from "./run-dsl.ts";
import type { Workspace } from "./run-dsl.ts";

type StepRun = Workspace & { end: ExploreStepEnd; printed: string[]; requests: number };

const ABOUT_TICKET = { ticket: TICKET.number, repo: TICKET.repo };
const REPORT_COMMENT =
  /^## Request\nPoll each configured repo once\.\n[^]*\nVERDICT: easy-call — one small PR$/;

async function run(
  t: TestContext,
  step: AcceptedExploreStep,
  change: (workspace: Workspace) => void = () => {},
): Promise<StepRun> {
  const workspace = newWorkspace(t);
  change(workspace);
  const { github, stagedFilesFolder } = workspace;
  const printed: string[] = [];
  let requests = 0;
  const end = await runExploreStep(step, {
    async github(input, init) {
      requests++;
      return github.fetch(input, init);
    },
    now: () => new Date(NOW),
    print: (line) => printed.push(line),
    checkout: "/srv/work/shop",
    home: HOME,
    stagedFilesFolder,
  });
  return { ...workspace, end, printed, requests };
}

function runWithReport(
  t: TestContext,
  kind: "post" | "hand-off",
  report: string,
  change: (workspace: Workspace) => void = () => {},
): Promise<StepRun> {
  const folder = mkdtempSync(join(tmpdir(), "explore-report-"));
  t.after(() => rmSync(folder, { recursive: true }));
  const reportFile = join(folder, "report.json");
  writeFileSync(reportFile, report);
  return run(t, { kind, ...ABOUT_TICKET, reportFile }, change);
}

test("the schema step outputs the schema that reports are checked against", async (t) => {
  const { end, requests } = await run(t, { kind: "schema" });
  assert.deepEqual(end, { result: "done", outputs: { "json-schema": exploreJsonSchema } });
  assert.equal(requests, 0);
});

test("the stage step stages the other tickets except the parents, and leaves the ticket to the workflow", async (t) => {
  const { end, stagedFilesFolder, printed } = await run(
    t,
    { kind: "stage", ...ABOUT_TICKET },
    ({ github, ticket }) => {
      ticket.parent = "acme/shop#3";
      github.issues.push(
        newIssue({ repo: "acme/shop", number: 3, title: "Goal" }),
        newIssue({ repo: "acme/shop", number: 7, title: "Export orders" }),
      );
    },
  );
  assert.deepEqual(end, { result: "done", outputs: {} });
  assert.deepEqual(printed, []);
  const others = readFileSync(join(stagedFilesFolder, "tickets.md"), "utf8");
  assert.deepEqual(others.match(/^## .*/gm), ["## #7 (open) Export orders"]);
  assert.ok(!existsSync(join(stagedFilesFolder, "ticket.md")));
});

test("the stage step fails when the tickets can't be read", async (t) => {
  const { end, printed, stagedFilesFolder } = await run(
    t,
    { kind: "stage", ...ABOUT_TICKET },
    ({ github }) => {
      github.outage = { status: 503, message: "Service Unavailable" };
    },
  );
  const detail = "can't read the other tickets: 503 Service Unavailable";
  assert.deepEqual(end, {
    result: "failed",
    outputs: { outcome: "failure", detail, posted: false },
  });
  assert.deepEqual(printed, [detail]);
  assert.ok(!existsSync(stagedFilesFolder));
});

test("an easy-call is posted without a next step, which the hand-off adds", async (t) => {
  const { end, ticket, printed } = await runWithReport(t, "post", reporting());
  assert.deepEqual(end, {
    result: "done",
    outputs: { verdict: "easy-call", outcome: "verdict", detail: "easy-call", posted: true },
  });
  assert.equal(ticket.comments.length, 1);
  assert.match(ticket.comments[0] ?? "", REPORT_COMMENT);
  assert.deepEqual(ticket.labels, ["agent:explore", "sf:github", "verdict:easy-call"]);
  assert.deepEqual(printed, []);
});

for (const [value, nextStep] of [
  [
    "needs-a-human",
    "🧑‍🏫 **Next step:** apply the `agent:grill-with-docs` label to grill this ticket in Slack, or pick it up by hand.",
  ],
  [
    "blocked",
    "⛔ **Next step:** add what is missing, then remove the `agent:explore` label and add it again.",
  ],
] as const) {
  test(`a ${value} verdict is posted with its next step`, async (t) => {
    const report = reporting({ verdict: { value, reason: "pick a store" } });
    const { end, ticket } = await runWithReport(t, "post", report, (workspace) => {
      workspace.ticket.labels.push("verdict:easy-call");
    });
    assert.partialDeepStrictEqual(end, { result: "done", outputs: { verdict: value } });
    assert.equal(ticket.comments.length, 1);
    assert.ok(
      ticket.comments[0]?.endsWith(`\nVERDICT: ${value} — pick a store\n\n${nextStep}`),
      ticket.comments[0],
    );
    assert.deepEqual(ticket.labels, ["agent:explore", "sf:github", `verdict:${value}`]);
  });
}

test("an already-built ticket is posted with its pointer, then closed as completed", async (t) => {
  const report = reporting({
    built: [{ path: "src/poll.py", note: "polls once" }],
    verdict: { value: "already-built", reason: "it exists" },
  });
  const { end, ticket } = await runWithReport(t, "post", report);
  assert.partialDeepStrictEqual(end, { result: "done", outputs: { verdict: "already-built" } });
  assert.match(ticket.comments[0] ?? "", /\n## Already built\n- `src\/poll\.py` — polls once\n/);
  assert.ok(
    ticket.comments[0]?.endsWith("so the ticket is closed as completed."),
    ticket.comments[0],
  );
  assert.deepEqual(ticket.labels, ["agent:explore", "sf:github", "verdict:already-built"]);
  assert.partialDeepStrictEqual(ticket, { state: "closed", state_reason: "completed" });
});

test("every other verdict leaves the ticket open, a protected easy-call too", async (t) => {
  const reports = [
    ...(["easy-call", "needs-a-human", "blocked"] as const).map((value) =>
      reporting({ verdict: { value, reason: "x" } }),
    ),
    reporting({ where: [{ path: ".github/workflows/ci.yml", note: "changes here" }] }),
  ];
  for (const report of reports) {
    const { ticket } = await runWithReport(t, "post", report);
    assert.equal(ticket.state, "open");
  }
});

test("a ticket that can't be closed fails the step, which says what is done", async (t) => {
  const report = reporting({
    built: [{ path: "src/poll.py", note: "polls once" }],
    verdict: { value: "already-built", reason: "it exists" },
  });
  const { end, ticket } = await runWithReport(t, "post", report, ({ github }) => {
    github.failures = [null, null, "refused"];
  });
  assert.equal(
    end.outputs.detail,
    "can't close the ticket: 403 Resource not accessible by personal access token; already done: post the report, set the labels, remove the old verdict",
  );
  assert.equal(ticket.state, "open");
});

test("a hand-off starts implement, then says so", async (t) => {
  const { end, ticket } = await runWithReport(t, "hand-off", reporting());
  assert.deepEqual(end, { result: "done", outputs: {} });
  assert.deepEqual(ticket.labels, ["agent:explore", "agent:implement"]);
  assert.deepEqual(ticket.comments, [
    "✅ **Next step:** none for you: implement starts on its own.",
  ]);
});

test("a hand-off that touches a protected path only names it", async (t) => {
  const where = [{ path: ".github/workflows/ci.yml", note: "changes here" }];
  const { end, ticket } = await runWithReport(t, "hand-off", reporting({ where }));
  assert.deepEqual(end, { result: "done", outputs: {} });
  assert.deepEqual(ticket.labels, ["agent:explore"]);
  assert.deepEqual(ticket.comments, [
    "✋ **Next step:** a human has to build this: it touches a protected path (`.github/workflows/ci.yml`), so implement doesn't start.",
  ]);
});

test("a hand-off whose label is refused doesn't say that implement starts", async (t) => {
  const { end, ticket } = await runWithReport(t, "hand-off", reporting(), ({ github }) => {
    github.refusedLabel = "agent:implement";
  });
  const detail = "can't start implement: 403 Resource not accessible; already done: nothing";
  assert.deepEqual(end, {
    result: "failed",
    outputs: { outcome: "failure", detail, posted: false },
  });
  assert.deepEqual(ticket.comments, []);
});

test("a hand-off whose comment is refused says that implement started", async (t) => {
  const { end, ticket } = await runWithReport(t, "hand-off", reporting(), ({ github }) => {
    github.failures = [null, "refused"];
  });
  assert.equal(
    end.outputs.detail,
    "can't post the next step: 403 Resource not accessible by personal access token; already done: start implement",
  );
  assert.ok(ticket.labels.includes("agent:implement"));
});

test("only an easy-call is handed off", async (t) => {
  const report = reporting({ verdict: { value: "needs-a-human", reason: "pick a store" } });
  const { end, requests } = await runWithReport(t, "hand-off", report);
  assert.equal(end.result, "failed");
  assert.equal(end.outputs.detail, "only an easy-call is handed off, not needs-a-human");
  assert.equal(requests, 0);
});

test("a report whose labels are refused is still posted, and the step says so", async (t) => {
  const { end, ticket, printed } = await runWithReport(t, "post", reporting(), ({ github }) => {
    github.failures = [null, "refused"];
  });
  const detail =
    "can't set the labels: 403 Resource not accessible by personal access token; already done: post the report";
  assert.deepEqual(end, {
    result: "failed",
    outputs: { outcome: "failure", detail, posted: true },
  });
  assert.deepEqual(printed, [detail]);
  assert.equal(ticket.comments.length, 1);
});

test("an old verdict that can't be removed fails the step, which says what is set", async (t) => {
  const { end, ticket } = await runWithReport(t, "post", reporting(), (workspace) => {
    workspace.ticket.labels.push("verdict:blocked");
    workspace.github.failures = [null, null, "refused"];
  });
  assert.equal(
    end.outputs.detail,
    "can't remove the old verdict: 403 Resource not accessible by personal access token; already done: post the report, set the labels",
  );
  assert.ok(ticket.labels.includes("verdict:easy-call"));
});

test("a comment that times out is not sent twice, and the step says it may be there", async (t) => {
  const { end, requests } = await runWithReport(t, "post", reporting(), ({ github }) => {
    github.failures = ["timeout"];
  });
  assert.equal(
    end.outputs.detail,
    "can't post the report: 504 Gateway Timeout (it may have worked anyway); already done: nothing",
  );
  assert.equal(requests, 1);
});

for (const kind of ["post", "hand-off"] as const) {
  test(`${kind} publishes nothing from an invalid report, and names each error on one line`, async (t) => {
    const report = reporting({ request: `See ${HOME}/notes`, risks: ["/srv/work/shop/a.py"] });
    const invalid = JSON.stringify({ ...JSON.parse(report), "extra\nposted=true": 1 });
    const { end, printed, requests } = await runWithReport(t, kind, invalid);
    const { detail, ...outputs } = end.outputs;
    assert.equal(end.result, "failed");
    assert.deepEqual(outputs, { outcome: "failure", posted: false });
    assert.match(String(detail), /^invalid report: .*Unrecognized key: "extra posted=true"/);
    assert.ok(!String(detail).includes("\n"));
    assert.deepEqual(printed, [detail]);
    assert.equal(requests, 0);
  });
}

test("a report that names the checkout or the home folder is not posted", async (t) => {
  const report = reporting({
    request: `See ${HOME}/notes`,
    size: { prs: 1, note: "edit /srv/work/shop/a.py" },
  });
  const { end, requests } = await runWithReport(t, "post", report);
  const paths = ["request", "size.note"].map((path) => `${path}: contains a local/absolute path`);
  assert.equal(end.outputs.detail, `invalid report: ${paths.join("; ")}`);
  assert.equal(requests, 0);
});

test("nothing is posted when the report file can't be read", async (t) => {
  const reportFile = "/no/such/report.json";
  const { end, requests } = await run(t, { kind: "post", ...ABOUT_TICKET, reportFile });
  assert.equal(end.result, "failed");
  assert.match(String(end.outputs.detail), /^can't read the report file: ENOENT/);
  assert.equal(requests, 0);
});
