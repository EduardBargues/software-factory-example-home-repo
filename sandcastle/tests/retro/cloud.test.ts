import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readRetroStep, retroJsonSchema, runRetroStep } from "../../interface.ts";
import type {
  AcceptedRetroStep,
  ExploreReport,
  RetroOrigin,
  RetroStepEnd,
  StagedRetroCycle,
  Verdict,
} from "../../interface.ts";
import type { FakeGithub } from "../fakes/github.ts";
import { LINT, reporting } from "./run-dsl.ts";
import { filesIn, keptRun, newStagedCycle, prepare, retroTicketOf } from "./staging-dsl.ts";
import type { Cycle } from "./staging-dsl.ts";

const USAGE =
  "usage: cloud.ts retro schema | stage <pr> <owner/name> <cycle-file> | stage-explore <ticket> <owner/name> <explore-report-file> <cycle-file> | post <report-file> <cycle-file> | close <pr> <owner/name>";
const RETRO_TICKET = "https://github.com/acme/shop/issues/100";
const REPORT = reporting("One catch.", LINT);

const PR_ORIGIN: Extract<RetroOrigin, { kind: "pr" }> = {
  kind: "pr",
  pr: {
    number: 9,
    title: "Skip closed issues",
    url: "https://github.com/acme/shop/pull/9",
    outcome: "merged",
  },
  prDiff: "staged",
};

const CYCLE: StagedRetroCycle = {
  repo: "acme/shop",
  ticket: { number: 7, title: "Poll skips closed issues" },
  origin: PR_ORIGIN,
  keptCloudRuns: [
    {
      artifactName: "run-review-9-1-2",
      workflowRunUrl: "https://github.com/acme/shop/actions/runs/1",
      artifactUrl: "https://github.com/acme/shop/actions/runs/1/artifacts/5",
    },
  ],
  localRunSummaryFiles: ["run-explore-7-3.json"],
  missingRuns: [{ task: "implement", reason: "none-kept" }],
};

type Runner = {
  github: FakeGithub;
  cycleFile: string;
  reportFile: string;
  stagedFilesFolder: string;
  run: (
    step: AcceptedRetroStep,
  ) => Promise<{ end: RetroStepEnd; printed: string[]; requests: number }>;
};

const RUN_URL = "https://github.com/acme/shop/actions/runs/501";

function runner(
  t: TestContext,
  change: (cycle: Cycle) => void = () => {},
  runUrl = RUN_URL,
): Runner {
  const cycle = newStagedCycle();
  change(cycle);
  const { github, root, stagedFilesFolder, localRunsFolder } = prepare(t, cycle, [
    "GET issues",
    "POST issues",
    "PATCH issue",
    "POST issue/sub_issues",
  ]);
  return {
    github,
    cycleFile: join(root, "cycle.json"),
    reportFile: join(root, "report.json"),
    stagedFilesFolder,
    async run(step) {
      const printed: string[] = [];
      let requests = 0;
      const end = await runRetroStep(step, {
        async github(input, init) {
          requests++;
          return github.fetch(input, init);
        },
        print: (line) => printed.push(line),
        checkout: "/srv/work/shop",
        home: "/srv/dev",
        stagedFilesFolder,
        localRunsFolder,
        runUrl,
      });
      return { end, printed, requests };
    },
  };
}

async function post(
  t: TestContext,
  { report = REPORT, cycle = JSON.stringify(CYCLE), failures = [] as FakeGithub["failures"] } = {},
) {
  const { github, cycleFile, reportFile, run } = runner(t);
  github.failures = failures;
  writeFileSync(cycleFile, cycle);
  writeFileSync(reportFile, report);
  return { github, ...(await run({ kind: "post", reportFile, cycleFile })) };
}

for (const [args, expected] of [
  ["schema", { kind: "schema" }],
  [
    "stage 120 acme/shop cycle.json",
    { kind: "stage", pr: 120, repo: "acme/shop", cycleFile: "cycle.json" },
  ],
  [
    "stage-explore 7 acme/shop report.json cycle.json",
    {
      kind: "stage-explore",
      ticket: 7,
      repo: "acme/shop",
      reportFile: "report.json",
      cycleFile: "cycle.json",
    },
  ],
  [
    "post report.json cycle.json",
    { kind: "post", reportFile: "report.json", cycleFile: "cycle.json" },
  ],
] as const) {
  test(`"cloud.ts retro ${args}" names the ${expected.kind} step`, () => {
    assert.deepEqual(readRetroStep(args.split(" ")), expected);
  });
}

for (const [args, reason] of [
  [[], "no step given"],
  [[""], "no step given"],
  [["render"], "unknown step: render"],
  [["toString"], "unknown step: toString"],
  [["schema", "9"], "schema takes 0 arguments, not 1"],
  [["stage", "9", "acme/shop"], "stage takes 3 arguments, not 2"],
  [["stage", "9", "acme/shop", "cycle.json", "extra"], "stage takes 3 arguments, not 4"],
  [["stage", "", "acme/shop", "cycle.json"], "stage was given an empty argument"],
  [["stage", "9", "acme/shop", " "], "stage was given an empty argument"],
  [["stage", "09", "acme/shop", "cycle.json"], "09 is not a PR number"],
  [["stage", "0", "acme/shop", "cycle.json"], "0 is not a PR number"],
  [["stage", "9a", "acme/shop", "cycle.json"], "9a is not a PR number"],
  [["stage", "1e3", "acme/shop", "cycle.json"], "1e3 is not a PR number"],
  [["stage", "9", "shop", "cycle.json"], "shop is not an owner/name"],
  [["stage-explore", "7", "acme/shop", "cycle.json"], "stage-explore takes 4 arguments, not 3"],
  [["stage-explore", "07", "acme/shop", "r.json", "c.json"], "07 is not a ticket number"],
  [["stage-explore", "7", "shop", "r.json", "c.json"], "shop is not an owner/name"],
  [["post", "report.json"], "post takes 2 arguments, not 1"],
  [["post", "report.json", "cycle.json", "extra"], "post takes 2 arguments, not 3"],
  [["post", "report.json", ""], "post was given an empty argument"],
] as const) {
  test(`"cloud.ts retro ${args.join(" ")}" is refused: ${reason}`, () => {
    assert.deepEqual(readRetroStep(args), { kind: "refused", reason: `${reason}\n${USAGE}` });
  });
}

test("the schema step outputs the schema that reports are checked against", async (t) => {
  const { end, requests } = await runner(t).run({ kind: "schema" });
  assert.deepEqual(end, { result: "done", outputs: { "json-schema": retroJsonSchema } });
  assert.equal(requests, 0);
});

test("the cycle that the stage step keeps is the one the post step files", async (t) => {
  const { github, cycleFile, reportFile, stagedFilesFolder, run } = runner(t);
  const staged = await run({ kind: "stage", pr: 9, repo: "acme/shop", cycleFile });
  assert.deepEqual(staged.end, { result: "done", outputs: { "origin-file": cycleFile } });
  assert.ok(filesIn(stagedFilesFolder)?.["pr.md"]?.includes("Skip closed issues"));
  assert.deepEqual(staged.printed, []);
  assert.deepEqual(github.writes, []);

  writeFileSync(reportFile, REPORT);
  const { end, printed } = await run({ kind: "post", reportFile, cycleFile });
  const detail = `filed ${RETRO_TICKET} with 1 sub-issues, 0 seen before`;
  assert.deepEqual(end, {
    result: "done",
    outputs: { outcome: "report", detail, posted: true, "ticket-url": RETRO_TICKET },
  });
  assert.deepEqual(printed, [detail]);
  assert.deepEqual(
    github.issues.map(({ title }) => title),
    ['Retro: #7 "Poll skips closed issues"', "Lint bans bare except"],
  );
  assert.match(github.issues[0]?.body ?? "", /\[run-review-9-503-1\]/);
});

test("the stage step refuses a PR whose open retro ticket would be filed twice", async (t) => {
  const { cycleFile, run } = runner(t, (cycle) => {
    cycle.issues = [retroTicketOf(9)];
  });
  const { end, printed } = await run({ kind: "stage", pr: 9, repo: "acme/shop", cycleFile });
  assert.deepEqual(end, { result: "failed", outputs: {} });
  assert.deepEqual(printed, [
    `the retro stopped before its agent ran: PR #9 already has an open retro ticket, ${RETRO_TICKET}: close it to post another`,
  ]);
  assert.ok(!existsSync(cycleFile));
});

test("an invalid report files nothing, and its detail names each error on one line", async (t) => {
  const report = reporting("See <b>this</b>.", { ...LINT, repo: "acme/docs" });
  const { end, printed, requests } = await post(t, { report });
  const errors = [
    "summary: HTML/tags are not allowed",
    "proposals[0].repo: must be acme/shop or EduardBargues/software-factory-example-home-repo, not acme/docs",
  ];
  assert.deepEqual(end, {
    result: "failed",
    outputs: {
      outcome: "failure",
      detail: `invalid report: ${errors.join("; ")}`,
      posted: false,
      "ticket-url": "",
    },
  });
  assert.deepEqual(printed, [`invalid report: ${errors.join("; ")}`]);
  assert.equal(requests, 0);
});

test("a report that names the checkout or the home folder files nothing", async (t) => {
  const evidence = ["/srv/work/shop/app.py", "/srv/dev/notes"].map((path) => ({
    cites: "review run 1",
    happened: `it read ${path}`,
  }));
  const { end, requests } = await post(t, { report: reporting("Paths.", { ...LINT, evidence }) });
  const errors = [0, 1].map(
    (index) => `proposals[0].evidence[${index}].happened: contains a local/absolute path`,
  );
  assert.equal(end.outputs.detail, `invalid report: ${errors.join("; ")}`);
  assert.equal(requests, 0);
});

test("a filing that stops part-way fails the step, which still outputs the retro ticket", async (t) => {
  const { end } = await post(t, { failures: [null, null, "refused"] });
  const { detail, ...outputs } = end.outputs;
  assert.equal(end.result, "failed");
  assert.deepEqual(outputs, { outcome: "failure", posted: true, "ticket-url": RETRO_TICKET });
  assert.match(String(detail), /^filing stopped part-way through /);
});

test("a filing that posts nothing fails the step without a retro ticket", async (t) => {
  const { end } = await post(t, { failures: [null, "refused"] });
  const { detail, ...outputs } = end.outputs;
  assert.equal(end.result, "failed");
  assert.deepEqual(outputs, { outcome: "failure", posted: false, "ticket-url": "" });
  assert.match(String(detail), /^filing failed: 403 /);
});

const { ticket: _, ...WITHOUT_TICKET } = CYCLE;

for (const [name, cycle, reason] of [
  ["is not JSON", "not json", /^the cycle file is malformed: Unexpected token/],
  ["is empty", "", /^the cycle file is malformed: Unexpected end/],
  ["holds no cycle", "null", /^the cycle file is malformed: \(report\): /],
  ["names no ticket", WITHOUT_TICKET, /^the cycle file is malformed: ticket: /],
  [
    "names a repo without its owner",
    { ...CYCLE, repo: "shop" },
    /^the cycle file is malformed: repo: must be owner\/name$/,
  ],
  [
    "names a repo that is a folder",
    { ...CYCLE, repo: "acme/.." },
    /^the cycle file is malformed: repo: must be owner\/name$/,
  ],
  [
    "names half a ticket",
    { ...CYCLE, ticket: { ...CYCLE.ticket, number: 7.5 } },
    /^the cycle file is malformed: ticket\.number: /,
  ],
  [
    "names a PR outcome or diff that staging never keeps",
    { ...CYCLE, origin: { ...PR_ORIGIN, pr: { ...PR_ORIGIN.pr, outcome: "open" }, prDiff: "?" } },
    /^the cycle file is malformed: origin\.pr\.outcome: .+; origin\.prDiff: /,
  ],
  [
    "names an easy-call explore verdict",
    { ...CYCLE, origin: { kind: "explore", verdict: "easy-call", reason: "r", runUrl: "u" } },
    /^the cycle file is malformed: origin\.verdict: /,
  ],
  [
    "names an explore verdict without its reason or run",
    { ...CYCLE, origin: { kind: "explore", verdict: "blocked" } },
    /^the cycle file is malformed: origin\.reason: .+; origin\.runUrl: /,
  ],
  [
    "names no real PR or missing run",
    {
      ...CYCLE,
      origin: { ...PR_ORIGIN, pr: { ...PR_ORIGIN.pr, number: 0 } },
      missingRuns: [{ task: "retro", reason: "expired" }],
    },
    /^the cycle file is malformed: origin\.pr\.number: .+; missingRuns\[0\]\.task: /,
  ],
] as const) {
  test(`nothing is filed when the cycle file ${name}`, async (t) => {
    const text = typeof cycle === "string" ? cycle : JSON.stringify(cycle);
    const { end, printed, requests } = await post(t, { cycle: text });
    const { detail, ...outputs } = end.outputs;
    assert.equal(end.result, "failed");
    assert.deepEqual(outputs, { outcome: "failure", posted: false, "ticket-url": "" });
    assert.match(String(detail), reason);
    assert.deepEqual(printed, [detail]);
    assert.equal(requests, 0);
  });
}

test("every outcome, missing run and diff that a stage step can keep is filed", async (t) => {
  const closed: StagedRetroCycle = {
    ...CYCLE,
    origin: { ...PR_ORIGIN, pr: { ...PR_ORIGIN.pr, outcome: "closed" }, prDiff: "too-large" },
    missingRuns: [
      { task: "explore", reason: "none-kept" },
      { task: "implement", reason: "expired" },
      { task: "review", reason: "still-running" },
    ],
  };
  const { github, end } = await post(t, { cycle: JSON.stringify(closed) });
  assert.equal(end.result, "done", JSON.stringify(end));
  const body = github.issues[0]?.body ?? "";
  for (const line of [
    'PR acme/shop#9 "Skip closed issues" (closed).',
    "- PR: https://github.com/acme/shop/pull/9 (closed)",
    "- Diff: not staged, GitHub says it is too large",
  ]) {
    assert.ok(body.includes(line), `${line}\n\nis not in\n\n${body}`);
  }
});

for (const missing of ["cycle", "report"] as const) {
  test(`nothing is filed when the ${missing} file can't be read`, async (t) => {
    const { cycleFile, reportFile, run } = runner(t);
    if (missing === "report") writeFileSync(cycleFile, JSON.stringify(CYCLE));
    const { end, requests } = await run({ kind: "post", reportFile, cycleFile });
    const { detail, ...outputs } = end.outputs;
    assert.equal(end.result, "failed");
    assert.deepEqual(outputs, { outcome: "failure", posted: false, "ticket-url": "" });
    assert.match(String(detail), new RegExp(`^can't read the ${missing} file: ENOENT`));
    assert.equal(requests, 0);
  });
}

for (const verdict of ["needs-a-human", "blocked"] as const) {
  test(`a cycle that stopped at a ${verdict} explore verdict is filed naming the verdict and its explore run, with no PR`, async (t) => {
    const runUrl = "https://github.com/acme/shop/actions/runs/501";
    const reason = "The ticket names no acceptance criteria.\nAsk @owner.";
    const explored: StagedRetroCycle = {
      ...CYCLE,
      origin: { kind: "explore", verdict, reason, runUrl },
      missingRuns: [],
    };
    const { github, end } = await post(t, { cycle: JSON.stringify(explored) });
    assert.equal(end.result, "done", JSON.stringify(end));
    const body = github.issues[0]?.body ?? "";
    for (const line of [
      `- **Origin:** the retro of acme/shop#7 "Poll skips closed issues" (explore verdict ${verdict}: The ticket names no acceptance criteria. Ask @\u200bowner).`,
      `- Ticket: acme/shop#7 "Poll skips closed issues"\n- Explore run: ${runUrl} (${verdict})\n- Kept runs:`,
    ]) {
      assert.ok(body.includes(line), `${line}\n\nis not in\n\n${body}`);
    }
    assert.ok(!body.includes("- PR:"), body);
    assert.ok(body.endsWith("- Local runs (not uploaded):\n  - `run-explore-7-3.json`"), body);
    assert.match(
      github.issues[1]?.body ?? "",
      /From the retro of acme\/shop#7 "Poll skips closed issues"\.$/,
    );
  });
}
test("a tag split across the ticket's title and the explore reason can't render as HTML", async (t) => {
  const explored: StagedRetroCycle = {
    ...CYCLE,
    ticket: { number: 7, title: "Fix `foo" },
    origin: { kind: "explore", verdict: "blocked", reason: "`<b>` y", runUrl: "https://x.io/1" },
    missingRuns: [],
  };
  const { github } = await post(t, { cycle: JSON.stringify(explored) });
  const body = github.issues[0]?.body ?? "";
  assert.ok(body.includes('"Fix `foo" (explore verdict blocked: `<\u200bb>` y).'), body);
});

const exploreReport = (value: Verdict): ExploreReport => ({
  request: "Skip closed issues in the poll.",
  where: [{ path: "poll.py", note: "the filter" }],
  blast_radius: { level: "small", note: "one module" },
  door: { type: "two-way", note: "reversible" },
  size: { prs: 1, note: "skips closed issues" },
  readiness: { ready: false, gaps: ["no acceptance criteria"] },
  risks: ["which states count as closed"],
  duplicates: [],
  built: [],
  verdict: { value, reason: "The ticket names no acceptance criteria." },
});

function stageExplore(
  t: TestContext,
  {
    verdict = "needs-a-human" as Verdict,
    report = JSON.stringify(exploreReport(verdict)),
    change = (() => {}) as (cycle: Cycle) => void,
    runUrl = RUN_URL,
  } = {},
) {
  const it = runner(t, change, runUrl);
  writeFileSync(it.reportFile, report);
  const step = { kind: "stage-explore", ticket: 7, repo: "acme/shop" } as const;
  const staged = it.run({ ...step, reportFile: it.reportFile, cycleFile: it.cycleFile });
  return { ...it, staged };
}

for (const verdict of ["needs-a-human", "blocked"] as const) {
  test(`a ${verdict} explore verdict stages its ticket and explore run with no PR, and its retro names the verdict`, async (t) => {
    const { github, cycleFile, reportFile, stagedFilesFolder, run, staged } = stageExplore(t, {
      verdict,
    });
    const { end, printed } = await staged;
    assert.deepEqual(end, { result: "done", outputs: { "origin-file": cycleFile } });
    assert.deepEqual(printed, []);
    const files = filesIn(stagedFilesFolder) ?? {};
    assert.deepEqual(Object.keys(files).toSorted(), [
      "explore.md",
      "runs.md",
      "runs/run-explore-7-501-1/run-summary.json",
      "runs/run-explore-7-501-1/transcript.jsonl",
      "ticket.md",
    ]);
    assert.match(files["explore.md"] ?? "", new RegExp(`^# Explore verdict: ${verdict}\n`));
    assert.ok(files["explore.md"]?.includes("The ticket names no acceptance criteria."));
    assert.ok(files["explore.md"]?.includes("- no acceptance criteria"));
    assert.ok(files["ticket.md"]?.includes("# Ticket #7: Poll skips closed issues"));
    assert.ok(files["runs.md"]?.includes("## Missing runs\nNone."));

    writeFileSync(reportFile, REPORT);
    const posted = await run({ kind: "post", reportFile, cycleFile });
    assert.equal(posted.end.result, "done", JSON.stringify(posted.end));
    const body = github.issues[0]?.body ?? "";
    assert.ok(
      body.includes(
        `- **Origin:** the retro of acme/shop#7 "Poll skips closed issues" (explore verdict ${verdict}: The ticket names no acceptance criteria).`,
      ),
      body,
    );
    assert.ok(body.includes(`- Explore run: ${RUN_URL} (${verdict})`), body);
    assert.ok(!body.includes("- PR:"), body);
    assert.ok(!body.includes("Missing runs"), body);
    assert.match(
      github.issues[1]?.body ?? "",
      /From the retro of acme\/shop#7 "Poll skips closed issues"\.$/,
    );
  });
}

const stopsWith = async (
  staged: Promise<{ end: RetroStepEnd; printed: string[] }>,
  reason: string,
): Promise<void> => {
  const { end, printed } = await staged;
  assert.deepEqual(end, { result: "failed", outputs: {} });
  assert.deepEqual(printed, [`the retro stopped before its agent ran: ${reason}`]);
};

test("an easy-call explore verdict starts no retro", async (t) => {
  const { staged, cycleFile } = stageExplore(t, { verdict: "easy-call" });
  await stopsWith(staged, "ticket #7's explore verdict is easy-call: it starts no retro");
  assert.ok(!existsSync(cycleFile));
});

test("an already-built explore verdict starts no retro", async (t) => {
  const { staged } = stageExplore(t, {
    report: JSON.stringify({
      ...exploreReport("already-built"),
      built: [{ path: "poll.py", note: "skips them" }],
    }),
  });
  await stopsWith(staged, "ticket #7's explore verdict is already-built: it starts no retro");
});

test("an explore run whose open retro ticket would be filed twice is refused", async (t) => {
  const earlier = retroTicketOf(9, {
    body: `## Origin\n\n- Ticket: acme/shop#7\n- Explore run: ${RUN_URL} (blocked)`,
  });
  const { staged } = stageExplore(t, {
    change: (cycle) => {
      cycle.issues = [earlier];
    },
  });
  await stopsWith(
    staged,
    `ticket #7 already has an open retro ticket, ${RETRO_TICKET}: close it to post another`,
  );
});

test("an open retro ticket of another explore run of the ticket does not stop the retro", async (t) => {
  const earlier = retroTicketOf(9, {
    body: `## Origin\n\n- Explore run: https://github.com/acme/shop/actions/runs/400 (blocked)`,
  });
  const { staged } = stageExplore(t, {
    change: (cycle) => {
      cycle.issues = [earlier];
    },
  });
  assert.equal((await staged).end.result, "done");
});

test("an explore verdict with no kept explore run is refused", async (t) => {
  const { staged } = stageExplore(t, {
    change: (cycle) => {
      cycle.keptRuns = [keptRun("run-implement-7-502-1"), keptRun("run-review-9-503-1")];
    },
  });
  await stopsWith(
    staged,
    "ticket #7's explore has no kept run, in the cloud or locally: explore: no run was kept",
  );
});

test("an explore report file that is not an explore report stages nothing", async (t) => {
  const { staged, stagedFilesFolder } = stageExplore(t, { report: '{"verdict":"blocked"}' });
  const { printed } = await staged;
  assert.match(printed[0] ?? "", /: the explore report file is malformed: request: /);
  assert.equal(filesIn(stagedFilesFolder), undefined);
});

test("an explore verdict outside a workflow run stages nothing", async (t) => {
  const { staged } = stageExplore(t, { runUrl: "" });
  await stopsWith(staged, "no workflow run names the explore run");
});
