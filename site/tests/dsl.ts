import assert from "node:assert/strict";
import { loadRecords, showRange } from "../records/interface.ts";
import type {
  ChildRepo,
  LoadedRecords,
  LoadedRepo,
  NumberName,
  NumberView,
  Range,
  RangeView,
  TaskName,
  TaskNumberName,
  Totals,
  Week,
} from "../records/interface.ts";

type StoredRecord = Record<string, unknown>;

type Answer = () => Response;

type Scenario = {
  repos: ChildRepo[];
  answers: Map<string, Answer>;
  bugTickets?: Answer;
  requests: string[];
  records?: LoadedRecords;
  view?: RangeView;
};

type Figure = Pick<NumberView, "figure" | "isAtLeast">;

const recordsUrl = (repo: ChildRepo): string =>
  `https://raw.githubusercontent.com/${repo}/metrics/ticket-records.jsonl`;

const bugTicketsUrl = (repos: ChildRepo[]): string => {
  const owners = new Set(repos.map((repo) => repo.split("/")[0]));
  const query = [
    '"caused by" in:body is:issue',
    ...repos.map((repo) => `repo:${repo}`),
    ...[...owners].map((owner) => `author:${owner}`),
  ];
  return `https://api.github.com/search/issues?q=${encodeURIComponent(query.join(" "))}&per_page=100`;
};

const recordOf = (pr: number, fields: StoredRecord): StoredRecord => ({
  ticket: pr - 1,
  pr,
  outcome: "merged",
  finished_at: `2026-12-01T00:00:${String(pr).padStart(2, "0")}Z`,
  stops: 0,
  failed_runs: 0,
  agent_minutes: 10,
  cost_usd: 1,
  cost_complete: true,
  coverage: 90,
  mutation_score: 80,
  changed_mutation_score: 70,
  ...fields,
});

const TASKS: TaskName[] = ["explore", "implement", "review", "retro"];

const tasksWith = (task: TaskName, fields: StoredRecord): StoredRecord =>
  Object.fromEntries(
    TASKS.map((name) => {
      const idle = { stops: 0, runs: 0, models: [], failed_runs: 0, agent_minutes: 0, cost_usd: 0 };
      return [name, name === task ? { ...idle, ...fields } : idle];
    }),
  );

const fakeGithub =
  (answers: Map<string, Answer>, requests: string[]): typeof fetch =>
  async (url) => {
    requests.push(String(url));
    return (answers.get(String(url)) ?? (() => new Response("404: Not Found", { status: 404 })))();
  };

const answerFor = (scenario: Scenario, repo: ChildRepo, answer: Answer): void => {
  scenario.repos.push(repo);
  scenario.answers.set(recordsUrl(repo), answer);
};

const viewOf = ({ view }: Scenario): RangeView => view ?? assert.fail("no range was shown");

const numberIn = (scenario: Scenario, name: NumberName): NumberView | undefined =>
  viewOf(scenario).numbers.find((number) => number.name === name);

const byTaskIn = (
  scenario: Scenario,
  name: TaskNumberName,
): RangeView["taskNumbers"][0]["byTask"] =>
  viewOf(scenario).taskNumbers.find((number) => number.name === name)?.byTask ??
  assert.fail(`${name} is left out`);

const successRatesBy = (
  scenario: Scenario,
  pick: (rate: RangeView["successRates"][0]) => number | null,
): Record<string, number | null> =>
  Object.fromEntries(viewOf(scenario).successRates.map((rate) => [rate.task, pick(rate)]));

export const given = {
  no_child_repos(): Scenario {
    return { repos: [], answers: new Map(), requests: [] };
  },

  a_repo_with_records(scenario: Scenario, repo: ChildRepo, records: StoredRecord[]): void {
    const lines = records.map((fields, index) => recordOf(index + 1, fields));
    const text = lines.map((line) => `${JSON.stringify(line)}\n`).join("");
    answerFor(scenario, repo, () => new Response(text));
  },

  a_repo_where_a_task_ran(
    scenario: Scenario,
    repo: ChildRepo,
    task: TaskName,
    tickets: { ticket?: StoredRecord; task: StoredRecord }[],
  ): void {
    const records = tickets.map(({ ticket, task: fields }) => ({
      tasks: tasksWith(task, fields),
      ...ticket,
    }));
    given.a_repo_with_records(scenario, repo, records);
  },

  bug_tickets(scenario: Scenario, tickets: { repo: ChildRepo; body: string | null }[]): void {
    const items = tickets.map(({ repo, body }) => ({
      repository_url: `https://api.github.com/repos/${repo}`,
      body,
    }));
    scenario.bugTickets = () => Response.json({ total_count: items.length, items });
  },

  the_search_for_bug_tickets_fails(scenario: Scenario, status: number): void {
    scenario.bugTickets = () => new Response("", { status });
  },

  more_bug_tickets_than_one_search_returns(scenario: Scenario): void {
    const other = { repository_url: "https://api.github.com/repos/acme/shop", body: null };
    const items = Array.from({ length: 100 }, () => other);
    scenario.bugTickets = () => Response.json({ total_count: 101, items });
  },

  the_search_for_bug_tickets_times_out(scenario: Scenario): void {
    scenario.bugTickets = () =>
      Response.json({ total_count: 0, incomplete_results: true, items: [] });
  },

  the_search_for_bug_tickets_cannot_be_reached(scenario: Scenario): void {
    scenario.bugTickets = () => {
      throw new TypeError("Failed to fetch");
    };
  },

  a_repo_whose_file_is(scenario: Scenario, repo: ChildRepo, text: string): void {
    answerFor(scenario, repo, () => new Response(text));
  },

  a_repo_without_a_file({ repos }: Scenario, repo: ChildRepo): void {
    repos.push(repo);
  },

  a_repo_github_fails_for(scenario: Scenario, repo: ChildRepo, status: number): void {
    answerFor(scenario, repo, () => new Response("", { status }));
  },

  a_repo_that_cannot_be_reached(scenario: Scenario, repo: ChildRepo): void {
    answerFor(scenario, repo, () => {
      throw new TypeError("Failed to fetch");
    });
  },
};

export const when = {
  async the_range_is_shown(scenario: Scenario, range: Partial<Range> = {}): Promise<void> {
    const answers = new Map(scenario.answers);
    answers.set(
      bugTicketsUrl(scenario.repos),
      scenario.bugTickets ?? (() => Response.json({ total_count: 0, items: [] })),
    );
    const github = fakeGithub(answers, scenario.requests);
    scenario.records ??= await loadRecords(scenario.repos, { github });
    scenario.view = showRange(scenario.records, { repo: "all", last: "all", ...range });
  },
};

export const outcome = {
  the_prs_are(scenario: Scenario, expected: string[]): void {
    const shown = viewOf(scenario).tickets.map(({ prUrl }) => prUrl);
    assert.deepEqual(
      shown,
      expected.map((pr) => `https://github.com/${pr}`),
    );
  },

  the_tickets_link_to(scenario: Scenario, expected: string[]): void {
    assert.deepEqual(
      viewOf(scenario).tickets.map(({ ticketUrl }) => ticketUrl),
      expected.map((ticket) => `https://github.com/${ticket}`),
    );
  },

  the_figure_is(scenario: Scenario, name: NumberName, expected: number | null): void {
    outcome.the_figure_reads(scenario, name, { figure: expected, isAtLeast: false });
  },

  the_figure_is_at_least(scenario: Scenario, name: NumberName, expected: number): void {
    outcome.the_figure_reads(scenario, name, { figure: expected, isAtLeast: true });
  },

  the_figure_reads(scenario: Scenario, name: NumberName, expected: Figure): void {
    const { figure, isAtLeast } = numberIn(scenario, name) ?? assert.fail(`${name} is left out`);
    assert.deepEqual({ figure, isAtLeast }, expected);
  },

  the_figures_before_are(
    scenario: Scenario,
    expected: Partial<Record<NumberName, Figure | null>>,
  ): void {
    const before = viewOf(scenario).numbers.map(({ name, before: figure }) => [name, figure]);
    assert.partialDeepStrictEqual(Object.fromEntries(before), expected);
  },

  the_tickets_before_are(scenario: Scenario, expected: number): void {
    assert.equal(viewOf(scenario).ticketsBefore, expected);
  },

  the_weeks_are(scenario: Scenario, expected: Week[]): void {
    assert.deepEqual(viewOf(scenario).weeks, expected);
  },

  the_runs_in_flight_are(scenario: Scenario, expected: Record<string, number | null>): void {
    const peaks = viewOf(scenario).runsInFlight.map(({ monday, runsInFlight }) => [
      monday,
      runsInFlight,
    ]);
    assert.deepEqual(Object.fromEntries(peaks), expected);
  },

  the_highest_peak_is(scenario: Scenario, expected: number | null): void {
    assert.equal(viewOf(scenario).highestInFlight.figure, expected);
  },

  the_highest_peak_before_is(scenario: Scenario, expected: number | null): void {
    assert.equal(viewOf(scenario).highestInFlight.before?.figure ?? null, expected);
  },

  the_totals_are(scenario: Scenario, expected: Partial<Totals>): void {
    assert.partialDeepStrictEqual(viewOf(scenario).totals, expected);
  },

  the_time_to_merge_is(scenario: Scenario, expected: RangeView["timeToMerge"]): void {
    assert.deepEqual(viewOf(scenario).timeToMerge, expected);
  },

  the_numbers_are(scenario: Scenario, expected: NumberName[]): void {
    assert.deepEqual(
      viewOf(scenario).numbers.map(({ name }) => name),
      expected,
    );
  },

  the_figures_by_task_are(
    scenario: Scenario,
    name: TaskNumberName,
    expected: Record<TaskName, number | null>,
  ): void {
    assert.deepEqual(
      Object.fromEntries(byTaskIn(scenario, name).map(({ task, figure }) => [task, figure])),
      expected,
    );
  },

  every_task_is_at_least(scenario: Scenario, name: TaskNumberName, expected: boolean): void {
    assert.deepEqual(
      byTaskIn(scenario, name).map(({ isAtLeast }) => isAtLeast),
      TASKS.map(() => expected),
    );
  },

  the_success_rates_are(scenario: Scenario, expected: Record<TaskName, number | null>): void {
    assert.deepEqual(
      successRatesBy(scenario, ({ figure }) => figure),
      expected,
    );
  },

  no_success_rate_is_at_least(scenario: Scenario): void {
    assert.deepEqual(
      viewOf(scenario).successRates.map(({ isAtLeast }) => isAtLeast),
      TASKS.map(() => false),
    );
  },

  the_success_rates_before_are(
    scenario: Scenario,
    expected: Record<TaskName, number | null>,
  ): void {
    assert.deepEqual(
      successRatesBy(scenario, ({ before }) => before?.figure ?? null),
      expected,
    );
  },

  the_search_for_bug_tickets_is_limited_to_authors(scenario: Scenario, expected: string[]): void {
    const searches = scenario.requests.filter((url) => url.includes("/search/issues"));
    const authors = searches.flatMap((url) =>
      [...decodeURIComponent(url).matchAll(/author:([\w-]+)/g)].map(([, author]) => author),
    );
    assert.deepEqual(authors, expected);
  },

  the_search_for_bug_tickets_is_not_made(scenario: Scenario): void {
    assert.deepEqual(
      scenario.requests.filter((url) => url.includes("/search/issues")),
      [],
    );
  },

  the_defect_rate_is(scenario: Scenario, expected: number | null): void {
    assert.equal(viewOf(scenario).defectRate.figure, expected);
  },

  the_defect_rate_before_is(scenario: Scenario, expected: number | null): void {
    assert.equal(viewOf(scenario).defectRate.before?.figure ?? null, expected);
  },

  the_task_numbers_are(scenario: Scenario, expected: TaskNumberName[]): void {
    assert.deepEqual(
      viewOf(scenario).taskNumbers.map(({ name }) => name),
      expected,
    );
  },

  the_models_are(scenario: Scenario, expected: Record<TaskName, string[]>): void {
    assert.deepEqual(
      Object.fromEntries(viewOf(scenario).taskModels.map(({ task, models }) => [task, models])),
      expected,
    );
  },

  the_tickets_show_for(
    scenario: Scenario,
    task: TaskName,
    name: TaskNumberName,
    expected: (number | null)[],
  ): void {
    assert.deepEqual(
      viewOf(scenario).tickets.map(({ tasks }) => tasks[task].numbers[name]),
      expected,
    );
  },

  the_number_is_left_out(scenario: Scenario, name: NumberName): void {
    assert.equal(numberIn(scenario, name), undefined);
  },

  the_tickets_show(scenario: Scenario, name: NumberName, expected: (number | null)[]): void {
    assert.deepEqual(
      viewOf(scenario).tickets.map(({ numbers }) => numbers[name]),
      expected,
    );
  },

  the_counts_are(scenario: Scenario, expected: { merged: number; closed: number }): void {
    const { merged, closed } = viewOf(scenario).totals;
    assert.deepEqual({ merged, closed }, expected);
  },

  the_repos_are({ records }: Scenario, expected: LoadedRepo[]): void {
    assert.deepEqual(records?.repos, expected);
  },
};
