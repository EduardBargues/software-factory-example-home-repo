import { chartOf } from "./chart.ts";
import { CHILD_REPOS } from "./child-repos.ts";
import { LABELS, dateOf, nameOf, written } from "./labels.ts";
import { loadRecords, showRange } from "./records/interface.ts";
import type { LoadedRecords, LoadedRepo, NumberView, RangeView } from "./records/interface.ts";

const SERIES = 6;

function byId<Kind extends HTMLElement>(id: string, kind: new () => Kind): Kind {
  const element = document.getElementById(id);
  if (!(element instanceof kind)) throw new Error(`the page has no #${id}`);
  return element;
}

function html<Tag extends keyof HTMLElementTagNameMap>(
  tag: Tag,
  className: string,
  ...children: (Node | string)[]
): HTMLElementTagNameMap[Tag] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

const repoPicker = byId("repo", HTMLSelectElement);
const lastPicker = byId("last", HTMLInputElement);

const seriesOf = (repo: string): string =>
  `series-${CHILD_REPOS.findIndex((each) => each === repo) % SERIES}`;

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

function legendOf({ name, byRepo }: NumberView): HTMLElement {
  const rows = byRepo.map(({ repo, figure, isAtLeast }) => {
    const value = written(name, figure, isAtLeast);
    return html("li", seriesOf(repo), html("span", "swatch"), `${nameOf(repo)}: ${value}`);
  });
  return html("ul", "legend", ...rows);
}

function cardOf(number: NumberView, { tickets }: RangeView): HTMLElement {
  const { name, figure, isAtLeast, byRepo } = number;
  const { question, unit } = LABELS[name];
  const value = html("p", "figure", written(name, figure, isAtLeast), " ");
  value.append(html("span", "unit", unit));
  return html(
    "section",
    "number",
    html("h2", "", question),
    value,
    ...(byRepo.length > 1 ? [legendOf(number)] : []),
    chartOf(name, tickets, seriesOf),
  );
}

function linkTo(number: number, url: string): HTMLElement {
  const link = html("a", "", `#${number}`);
  link.href = url;
  return link;
}

function tableOf({ tickets, numbers }: RangeView): HTMLElement {
  const names = numbers.map(({ name }) => name);
  const header = html(
    "tr",
    "",
    ...["Repo", "Ticket", "PR", "Finished", "Outcome"].map((title) => html("th", "text", title)),
    ...names.map((name) => html("th", "", LABELS[name].column)),
  );
  const rows = tickets.toReversed().map((ticket) => {
    return html(
      "tr",
      "",
      html("td", "text", nameOf(ticket.repo)),
      html("td", "text", linkTo(ticket.ticket, ticket.ticketUrl)),
      html("td", "text", linkTo(ticket.pr, ticket.prUrl)),
      html("td", "text", dateOf(ticket.finishedAt)),
      html("td", "text", ticket.outcome),
      ...names.map((name) => {
        const isAtLeast = name === "cost_usd" && !ticket.costComplete;
        return html("td", "", written(name, ticket.numbers[name], isAtLeast));
      }),
    );
  });
  return html("table", "", html("thead", "", header), html("tbody", "", ...rows));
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
    ...view.numbers.map((number) => cardOf(number, view)),
  );
  byId("tickets", HTMLDivElement).replaceChildren(
    ...(view.tickets.length > 0 ? [tableOf(view)] : []),
  );
}

repoPicker.append(
  new Option("All repos", "all"),
  ...CHILD_REPOS.map((repo) => new Option(nameOf(repo), repo)),
);
const records = await loadRecords(CHILD_REPOS, { github: (...request) => fetch(...request) });
const form = byId("range", HTMLFormElement);
form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("input", () => show(records));
byId("all", HTMLButtonElement).addEventListener("click", () => {
  lastPicker.value = String(Math.max(1, records.tickets.length));
  show(records);
});
show(records);
