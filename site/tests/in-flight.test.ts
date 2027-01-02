import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

const span = (started_at: string, finished_at: string) => ({ started_at, finished_at });

test("a week's peak is the most runs that ran at the same moment, over every ticket shown", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-10T00:00:00Z",
      run_spans: [span("2026-12-08T09:00:00Z", "2026-12-08T10:00:00Z")],
    },
  ]);
  given.a_repo_with_records(scenario, "acme/api", [
    {
      finished_at: "2026-12-11T00:00:00Z",
      run_spans: [
        span("2026-12-08T09:30:00Z", "2026-12-08T11:00:00Z"),
        span("2026-12-08T09:45:00Z", "2026-12-08T09:50:00Z"),
        span("2026-12-09T09:00:00Z", "2026-12-09T10:00:00Z"),
      ],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, { "2026-12-07": 3 });
});

test("the highest peak is that of the week with the most runs in flight", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-10T00:00:00Z",
      run_spans: [span("2026-12-08T09:00:00Z", "2026-12-08T10:00:00Z")],
    },
    {
      finished_at: "2026-12-17T00:00:00Z",
      run_spans: [
        span("2026-12-15T09:00:00Z", "2026-12-15T10:00:00Z"),
        span("2026-12-15T09:00:00Z", "2026-12-15T10:00:00Z"),
      ],
    },
    {
      finished_at: "2026-12-24T00:00:00Z",
      run_spans: [span("2026-12-22T09:00:00Z", "2026-12-22T10:00:00Z")],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_highest_peak_is(scenario, 2);
});

test("a run that finishes as another starts is not in flight with it", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-10T00:00:00Z",
      run_spans: [
        span("2026-12-08T09:00:00Z", "2026-12-08T10:00:00Z"),
        span("2026-12-08T10:00:00Z", "2026-12-08T11:00:00Z"),
      ],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, { "2026-12-07": 1 });
});

test("a run still in flight on Monday counts in both weeks", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-10T00:00:00Z",
      run_spans: [span("2026-12-13T23:00:00Z", "2026-12-14T01:00:00Z")],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, { "2026-12-07": 1, "2026-12-14": 1 });
});

test("a week whose tickets kept run times but ran nothing has none in flight", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-08T00:00:00Z",
      run_spans: [span("2026-12-08T09:00:00Z", "2026-12-08T10:00:00Z")],
    },
    { finished_at: "2026-12-22T00:00:00Z", run_spans: [] },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, { "2026-12-07": 1, "2026-12-14": null, "2026-12-21": 0 });
});

test("a ticket with a run time that is not a date has no run times measured", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-10T00:00:00Z",
      run_spans: [
        span("2026-12-08T09:00:00Z", "2026-12-08T10:00:00Z"),
        span("2026-12-08T11:00:00Z", "never"),
      ],
    },
    {
      finished_at: "2026-12-15T00:00:00Z",
      run_spans: [{ started_at: ["2026-12-15T09:00:00Z"], finished_at: "2026-12-15T10:00:00Z" }],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, { "2026-12-07": null, "2026-12-14": null });
});

test("a ticket with a run time far from the day it finished has no run times measured", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-10T00:00:00Z",
      run_spans: [span("0001-01-01T00:00:00Z", "2026-12-08T10:00:00Z")],
    },
    {
      finished_at: "2026-12-15T00:00:00Z",
      run_spans: [span("2026-12-15T09:00:00Z", "+200000-01-01T00:00:00Z")],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, { "2026-12-07": null, "2026-12-14": null });
});

test("a run a month before its ticket finished is still counted", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-10T00:00:00Z",
      run_spans: [span("2026-11-10T09:00:00Z", "2026-11-10T10:00:00Z")],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_highest_peak_is(scenario, 1);
});

test("a run more than 90 days from the day its ticket finished is dropped", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-10T00:00:00Z",
      run_spans: [span("2026-09-11T00:00:00Z", "2026-09-11T01:00:00Z")],
    },
    {
      finished_at: "2026-12-10T00:00:00Z",
      run_spans: [
        span("2026-09-10T00:00:00Z", "2026-09-10T01:00:00Z"),
        span("2026-09-10T00:00:00Z", "2026-09-10T01:00:00Z"),
      ],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_highest_peak_is(scenario, 1);
});

test("with one repo picked, only its tickets' runs are in flight", async () => {
  const scenario = given.no_child_repos();
  const ran = {
    finished_at: "2026-12-10T00:00:00Z",
    run_spans: [span("2026-12-08T09:00:00Z", "2026-12-08T10:00:00Z")],
  };
  given.a_repo_with_records(scenario, "acme/shop", [ran]);
  given.a_repo_with_records(scenario, "acme/api", [ran]);
  await when.the_range_is_shown(scenario, { repo: "acme/shop" });
  then.the_runs_in_flight_are(scenario, { "2026-12-07": 1 });
  then.the_highest_peak_is(scenario, 1);
});

test("when no ticket shown kept its run times, the peak is not measured", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { run_spans: [span("2026-12-01T00:00:00Z", "2026-12-01T01:00:00Z")] },
    { run_spans: "soon" },
    {},
  ]);
  await when.the_range_is_shown(scenario, { last: 2 });
  then.the_runs_in_flight_are(scenario, { "2026-11-30": null });
  then.the_highest_peak_is(scenario, null);
});

test("a week whose tickets kept no run times, and that no kept run reaches, is not measured", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { finished_at: "2026-12-08T00:00:00Z" },
    {
      finished_at: "2026-12-15T00:00:00Z",
      run_spans: [span("2026-12-14T09:00:00Z", "2026-12-14T10:00:00Z")],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, { "2026-12-07": null, "2026-12-14": 1 });
});

test("a week where one ticket kept no run times and no kept run reaches is not measured", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { finished_at: "2026-12-08T00:00:00Z" },
    { finished_at: "2026-12-09T00:00:00Z", run_spans: [] },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, { "2026-12-07": null });
});

test("a kept run counts in a week whose tickets kept no run times", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    { finished_at: "2026-12-08T00:00:00Z" },
    {
      finished_at: "2026-12-15T00:00:00Z",
      run_spans: [span("2026-12-08T09:00:00Z", "2026-12-08T10:00:00Z")],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, { "2026-12-07": 1, "2026-12-14": 0 });
});

test("the highest peak of the tickets picked is set against that of as many tickets before", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-10T00:00:00Z",
      run_spans: [span("2026-12-08T09:00:00Z", "2026-12-08T10:00:00Z")],
    },
    {
      finished_at: "2026-12-17T00:00:00Z",
      run_spans: [
        span("2026-12-15T09:00:00Z", "2026-12-15T10:00:00Z"),
        span("2026-12-15T09:30:00Z", "2026-12-15T10:00:00Z"),
      ],
    },
  ]);
  await when.the_range_is_shown(scenario, { last: 1 });
  then.the_highest_peak_is(scenario, 2);
  then.the_highest_peak_before_is(scenario, 1);
});

test("runs count in the week they ran, before or after every ticket's finish week", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-15T00:00:00Z",
      run_spans: [
        span("2026-12-04T09:00:00Z", "2026-12-04T10:00:00Z"),
        span("2026-12-04T09:00:00Z", "2026-12-04T10:00:00Z"),
        span("2026-12-22T09:00:00Z", "2026-12-22T10:00:00Z"),
      ],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, {
    "2026-11-30": 2,
    "2026-12-07": null,
    "2026-12-14": 0,
    "2026-12-21": 1,
  });
  then.the_highest_peak_is(scenario, 2);
});

test("a run that finishes as Monday starts adds no week", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-10T00:00:00Z",
      run_spans: [span("2026-12-13T23:00:00Z", "2026-12-14T00:00:00Z")],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, { "2026-12-07": 1 });
});

test("a run that starts as Monday does counts only in the week it starts", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [
    {
      finished_at: "2026-12-15T00:00:00Z",
      run_spans: [
        span("2026-12-13T23:00:00Z", "2026-12-14T00:00:00Z"),
        span("2026-12-14T00:00:00Z", "2026-12-14T01:00:00Z"),
        span("2026-12-14T00:00:00Z", "2026-12-14T01:00:00Z"),
      ],
    },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_runs_in_flight_are(scenario, { "2026-12-07": 1, "2026-12-14": 2 });
});
