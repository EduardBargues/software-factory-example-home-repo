import { chartOf } from "./chart.ts";
import { CHILD_REPOS } from "./child-repos.ts";
import { byId, html } from "./elements.ts";
import { LABELS, MISSING, TASKS, TASK_LABELS, nameOf, written } from "./labels.ts";
import type { Label } from "./labels.ts";
import { loadRecords, showRange } from "./records/interface.ts";
import type {
  LoadedRecords,
  LoadedRepo,
  NumberView,
  RangeView,
  TaskName,
  TaskNumberView,
  Ticket,
} from "./records/interface.ts";
import { TicketTable } from "./table.ts";

type LegendRow = { name: string; series: string; value: string };

const SERIES = 6;
const FIRST_TASK_SERIES = 2;

const repoPicker = byId("repo", HTMLSelectElement);
const lastPicker = byId("last", HTMLInputElement);
const table = new TicketTable();

const seriesOf = (repo: string): string =>
  `series-${CHILD_REPOS.findIndex((each) => each === repo) % SERIES}`;

const taskSeriesOf = (task: TaskName): string =>
  `series-${FIRST_TASK_SERIES + TASKS.indexOf(task)}`;

const costIsAtLeast =
  (name: string) =>
  ({ costComplete }: Ticket): boolean =>
    name === "cost_usd" && !costComplete;

function noticeOf(repo: LoadedRepo): string[] {
  if (repo.result === "no-records") return [`${nameOf(repo.repo)} has no ticket records yet.`];
  if (repo.result === "failed") {
    return [`The records of ${nameOf(repo.repo)} couldn't be loaded: ${repo.error}.`];
  }
  return [];
}

function summaryOf({ tickets, merged, closed }: RangeView): string {
  if (tickets.length === 0) return "No tickets to show.";
  const count = `${tickets.length} ${tickets.length === 1 ? "ticket" : "tickets"}`;
  const hollow = closed > 0 ? " (hollow dots)" : "";
  return `${count}: ${merged} merged, ${closed} closed without merging${hollow}.`;
}

function legendOf(rows: LegendRow[]): HTMLElement {
  const items = rows.map(({ name, series, value }) =>
    html("li", series, html("span", "swatch"), `${name}: ${value}`),
  );
  return html("ul", "legend", ...items);
}

function cardOf({ question }: Label, ...content: Node[]): HTMLElement {
  return html("section", "number", html("h3", "", question), ...content);
}

function numberCard(
  { name, figure, isAtLeast, byRepo }: NumberView,
  { tickets }: RangeView,
): HTMLElement {
  const label = LABELS[name];
  const value = html("p", "figure", written(label, figure, isAtLeast), " ");
  value.append(html("span", "unit", label.unit));
  const legend = byRepo.map((each) => ({
    name: nameOf(each.repo),
    series: seriesOf(each.repo),
    value: written(label, each.figure, each.isAtLeast),
  }));
  const lines = byRepo.map(({ repo }) => ({
    name: label.unit,
    series: seriesOf(repo),
    has: (ticket: Ticket) => ticket.repo === repo,
    valueOf: ({ numbers }: Ticket) => numbers[name],
  }));
  const chart = chartOf(label, tickets, lines, costIsAtLeast(name));
  return cardOf(label, value, ...(byRepo.length > 1 ? [legendOf(legend)] : []), chart);
}

function taskCard({ name, byTask }: TaskNumberView, { tickets }: RangeView): HTMLElement {
  const label = TASK_LABELS[name];
  const legend = byTask.map(({ task, figure, isAtLeast }) => ({
    name: task,
    series: taskSeriesOf(task),
    value: written(label, figure, isAtLeast),
  }));
  const lines = byTask.map(({ task }) => ({
    name: task,
    series: taskSeriesOf(task),
    has: () => true,
    valueOf: ({ tasks }: Ticket) => tasks[task].numbers[name],
  }));
  const chart = chartOf(label, tickets, lines, costIsAtLeast(name));
  return cardOf(label, html("p", "unit", label.unit), legendOf(legend), chart);
}

function modelsCard({ taskModels }: RangeView): HTMLElement {
  const rows = taskModels.map(({ task, models }) => ({
    name: task,
    series: taskSeriesOf(task),
    value: models.join(", ") || MISSING,
  }));
  return html("section", "number", html("h3", "", "Which models ran each task?"), legendOf(rows));
}

function show(records: LoadedRecords): void {
  if (!lastPicker.validity.valid) return;
  const repo = CHILD_REPOS.find((each) => each === repoPicker.value) ?? "all";
  const view = showRange(records, { repo, last: lastPicker.valueAsNumber });
  const notices = records.repos.filter((each) => repo === "all" || each.repo === repo);
  byId("notices", HTMLUListElement).replaceChildren(
    ...notices.flatMap(noticeOf).map((notice) => html("li", "", notice)),
  );
  byId("summary", HTMLParagraphElement).textContent = summaryOf(view);
  byId("numbers", HTMLDivElement).replaceChildren(
    ...view.numbers.map((number) => numberCard(number, view)),
  );
  byId("by-task", HTMLElement).hidden = view.taskNumbers.length === 0;
  byId("task-numbers", HTMLDivElement).replaceChildren(
    ...view.taskNumbers.map((number) => taskCard(number, view)),
    modelsCard(view),
  );
  byId("tickets", HTMLDivElement).hidden = view.tickets.length === 0;
  table.show(view.tickets);
}

repoPicker.append(
  new Option("All repos", "all"),
  ...CHILD_REPOS.map((repo) => new Option(nameOf(repo), repo)),
);
byId("tickets", HTMLDivElement).append(table.element);
const records = await loadRecords(CHILD_REPOS, { github: (...request) => fetch(...request) });
const form = byId("range", HTMLFormElement);
form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("input", () => show(records));
byId("all", HTMLButtonElement).addEventListener("click", () => {
  lastPicker.value = String(Math.max(1, records.tickets.length));
  show(records);
});
show(records);
