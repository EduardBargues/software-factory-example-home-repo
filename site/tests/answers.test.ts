import assert from "node:assert/strict";
import { test } from "node:test";
import { answersOf } from "../answers.ts";
import type { Range, TaskName } from "../records/interface.ts";
import { given, when } from "./dsl.ts";
import { installPage } from "./fake-dom.ts";
import type { FakeElement } from "./fake-dom.ts";

installPage("index.html");

type Ran = Partial<Record<TaskName, [runs: number, failed: number]>>;

const ran = (tasks: Ran) => ({
  tasks: Object.fromEntries(
    Object.entries(tasks).map(([task, [runs, failed_runs]]) => [task, { runs, failed_runs }]),
  ),
});

async function answersFor(records: object[], last: Range["last"] = "all"): Promise<FakeElement[]> {
  const lines = records.map((fields, index) =>
    JSON.stringify({
      ticket: index + 1,
      pr: index + 101,
      outcome: "merged",
      finished_at: `2026-12-01T00:00:${String(index).padStart(2, "0")}Z`,
      ...fields,
    }),
  );
  const scenario = given.no_child_repos();
  given.a_repo_whose_file_is(scenario, "acme/shop", lines.join("\n"));
  await when.the_range_is_shown(scenario, { last });
  const view = scenario.view ?? assert.fail("no range was shown");
  return answersOf(view) as unknown as FakeElement[];
}

function answerTo(answers: FakeElement[], question: string) {
  const card = answers.find((each) => each.all(({ tag }) => tag === "h2")[0]?.text === question);
  assert.ok(card, `no answer to ${question}`);
  return {
    headline: card.all(({ className }) => className === "figure")[0]?.text,
    rows: card
      .all(({ tag }) => tag === "tr")
      .map((row) => row.all(({ tag }) => tag === "th" || tag === "td").map(({ text }) => text)),
  };
}

const SUCCESS = "How often does each task give a usable result?";

const successOf = async (records: object[], last?: Range["last"]) =>
  answerTo(await answersFor(records, last), SUCCESS);

test("each task's success rate is shown before, now and as a change, higher being better", async () => {
  const answer = await successOf(
    [
      ran({ explore: [1, 0], implement: [2, 1], review: [1, 0] }),
      ran({ explore: [1, 0], implement: [4, 1], review: [2, 1] }),
    ],
    1,
  );
  assert.deepEqual(answer, {
    headline: "review succeeds least, in 50% of its runs",
    rows: [
      ["Task", "Before", "Now", "Change"],
      ["explore", "100%", "100%", "same"],
      ["implement", "50%", "75%", "↑ 25 points, better"],
      ["review", "100%", "50%", "↓ 50 points, worse"],
      ["retro", "–", "–", "–"],
    ],
  });
});

test("when several tasks succeed the least, the headline names them all", async () => {
  const { headline } = await successOf([ran({ explore: [2, 1], review: [2, 1], retro: [1, 0] })]);
  assert.equal(headline, "explore, review succeed least, in 50% of their runs");
});

test("when every run of the tasks that ran gave a usable result, the headline says so", async () => {
  const { headline } = await successOf([ran({ implement: [2, 0] })]);
  assert.equal(headline, "Every task that ran gives a usable result in every run");
});

test("when no task has a success rate, the headline says no runs are recorded", async () => {
  const { headline } = await successOf([{}]);
  assert.equal(headline, "– no runs recorded yet");
});

test("the defect rate is shown before, now and as a change, lower being better", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}, {}, {}, {}]);
  given.bug_tickets(scenario, [{ repo: "acme/shop", body: "Caused by #3" }]);
  await when.the_range_is_shown(scenario, { last: 2 });
  const view = scenario.view ?? assert.fail("no range was shown");
  const answers = answersOf(view) as unknown as FakeElement[];
  assert.deepEqual(answerTo(answers, "How often does a merged ticket cause a bug?"), {
    headline: "50% of the merged tickets are named as the cause of a bug ticket",
    rows: [
      ["Number", "Before", "Now", "Change"],
      ["Defect rate", "0%", "50%", "↑ 50 points, worse"],
    ],
  });
});

const headlinesOf = async (records: object[], last?: Range["last"]) => {
  const answers = await answersFor(records, last);
  return answers.map(
    (card) => card.all(({ className }) => className === "figure")[0]?.text ?? "no headline",
  );
};

const merged = (day: string, cost: number, coverage: number, minutes: number) => ({
  finished_at: `${day}T00:00:00Z`,
  stops: 0,
  coverage,
  cost_usd: cost,
  cost_complete: true,
  elapsed_minutes: {
    before_start: minutes,
    working: 0,
    waiting_for_human: 0,
    between_runs: 0,
  },
  tasks: { implement: { cost_usd: cost, models: ["opus"] } },
});

test("the other answers sum up cost, coverage, stops and time", async () => {
  const records = [merged("2026-11-02", 2, 80, 90), merged("2026-11-09", 1, 90, 30)];
  assert.deepEqual(await headlinesOf(records, 1), [
    "2 better, 0 worse last 1 ticket against the 1 before",
    "implement takes 100% of the dollars",
    "– no runs recorded yet",
    "0% of the merged tickets are named as the cause of a bug ticket",
    "100% 1 of 1 ticket merged without a stop",
    "1 ticket merged for $1.00, or $1.00 each",
    "30 min on average, over 1 merged ticket",
    "– no week here has its run times yet",
  ]);
});

test("with nothing measured, the other answers say so", async () => {
  const unmerged = { outcome: "closed", cost_complete: false, coverage: 90 };
  assert.deepEqual(await headlinesOf([unmerged]), [
    "Too early to tell there are no earlier tickets to compare with",
    "– no costs yet",
    "– no runs recorded yet",
    "– of the merged tickets are named as the cause of a bug ticket",
    "– 0 of 0 tickets merged without a stop",
    "0 tickets merged for –, or – each",
    "– no ticket here has its time recorded yet",
    "– no week here has its run times yet",
  ]);
});

test("a long history is charted week by week, across weeks without tickets or numbers", async () => {
  const records = [
    merged("2026-07-06", 1, 80, 0),
    merged("2026-07-13", 1, 80, 2000),
    { finished_at: "2026-07-20T00:00:00Z" },
    merged("2026-09-28", 3, 80, 100),
  ];
  const answers = await answersFor(records);
  const titles = answers.map((card) => card.all(({ tag }) => tag === "title").map((t) => t.text));
  assert.deepEqual(
    titles.map(({ length }) => length),
    [0, 0, 0, 0, 13, 13, 4, 13],
  );
  const [, , , , alone = [], money = []] = titles;
  assert.deepEqual(alone.slice(0, 4), [
    "Week of Jul 6: 1 of 1",
    "Week of Jul 13: 1 of 1",
    "Week of Jul 20: –",
    "Week of Jul 27: –",
  ]);
  assert.deepEqual(
    [money[0], money[3], money.at(-1)],
    ["Week of Jul 6: 1", "Week of Jul 27: 0", "Week of Sep 28: 1"],
  );
});

test("the time from asking to merged is written in the units that fit it", async () => {
  const written = await Promise.all(
    [0, 0.4, 1500].map(async (minutes) => {
      const answers = await answersFor([merged("2026-11-02", 1, 80, minutes)]);
      return answerTo(answers, "How long from asking to merged?").headline;
    }),
  );
  assert.deepEqual(
    written.map((headline) => headline?.split(" on average")[0]),
    ["0 min", "< 1 min", "1 d 1 h"],
  );
});

const IN_FLIGHT = "How many runs are in flight at once?";

const ranAt = (day: string, runs: number) => ({
  finished_at: `${day}T12:00:00Z`,
  run_spans: Array.from({ length: runs }, () => ({
    started_at: `${day}T09:00:00Z`,
    finished_at: `${day}T10:00:00Z`,
  })),
});

test("the runs in flight answer gives the highest weekly peak against the tickets before", async () => {
  const answers = await answersFor([ranAt("2026-11-02", 1), ranAt("2026-11-09", 3)], 1);
  assert.equal(
    answerTo(answers, IN_FLIGHT).headline,
    "3 at once at the highest weekly peak, ↑ 2, better than before",
  );
});

test("an unchanged highest peak reads as the same as before", async () => {
  const answers = await answersFor([ranAt("2026-11-02", 1), ranAt("2026-11-09", 1)], 1);
  assert.equal(
    answerTo(answers, IN_FLIGHT).headline,
    "1 at once at the highest weekly peak, same as before",
  );
});

test("the runs in flight chart gives each week's peak", async () => {
  const answers = await answersFor([
    ranAt("2026-11-02", 2),
    { finished_at: "2026-11-09T12:00:00Z" },
    ranAt("2026-11-16", 3),
  ]);
  const card = answers.find((each) => each.all(({ tag }) => tag === "h2")[0]?.text === IN_FLIGHT);
  assert.ok(card);
  assert.deepEqual(
    card.all(({ tag }) => tag === "title").map(({ text }) => text),
    ["Week of Nov 2: 2", "Week of Nov 9: –", "Week of Nov 16: 3"],
  );
  const heights = card
    .all(({ tag }) => tag === "rect")
    .map((bar) => Number(bar.getAttribute("height")));
  const tallest = Math.max(...heights);
  assert.ok(tallest > 0);
  assert.deepEqual(
    heights.map((height) => Math.round((height / tallest) * 3)),
    [2, 0, 3],
  );
});

test("without earlier tickets, the runs in flight answer gives the highest weekly peak alone", async () => {
  const answers = await answersFor([ranAt("2026-11-02", 2)]);
  assert.equal(answerTo(answers, IN_FLIGHT).headline, "2 at once at the highest weekly peak");
});

test("the highest peak isn't set against tickets before when one of them kept no run times", async () => {
  const unmeasured = { finished_at: "2026-11-01T12:00:00Z" };
  const answers = await answersFor(
    [unmeasured, ranAt("2026-11-02", 1), ranAt("2026-11-09", 3), ranAt("2026-11-16", 3)],
    2,
  );
  assert.equal(answerTo(answers, IN_FLIGHT).headline, "3 at once at the highest weekly peak");
});

test("the highest peak isn't set against tickets before when a ticket picked kept no run times", async () => {
  const unmeasured = { finished_at: "2026-11-16T12:00:00Z" };
  const answers = await answersFor(
    [ranAt("2026-11-02", 3), ranAt("2026-11-03", 3), ranAt("2026-11-09", 1), unmeasured],
    2,
  );
  assert.equal(answerTo(answers, IN_FLIGHT).headline, "1 at once at the highest weekly peak");
});

test("a week measured with nothing in flight reads 0, not as unmeasured", async () => {
  const idle = { finished_at: "2026-11-02T12:00:00Z", run_spans: [] };
  const answers = await answersFor([idle]);
  assert.equal(answerTo(answers, IN_FLIGHT).headline, "0 at once at the highest weekly peak");
  const titles = answers
    .find((each) => each.all(({ tag }) => tag === "h2")[0]?.text === IN_FLIGHT)
    ?.all(({ tag }) => tag === "title");
  assert.deepEqual(
    titles?.map(({ text }) => text),
    ["Week of Nov 2: 0"],
  );
});
