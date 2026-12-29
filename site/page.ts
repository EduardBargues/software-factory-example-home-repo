import { answersOf } from "./answers.ts";
import { CHILD_REPOS } from "./child-repos.ts";
import { byId, html } from "./elements.ts";
import { counted, nameOf } from "./labels.ts";
import { loadRecords, showRange } from "./records/interface.ts";
import type { LoadedRecords, LoadedRepo, RangeView } from "./records/interface.ts";
import { TicketTable } from "./table.ts";

const repoPicker = byId("repo", HTMLSelectElement);
const lastPicker = byId("last", HTMLInputElement);
const table = new TicketTable();

function noticeOf(repo: LoadedRepo): string[] {
  if (repo.result === "no-records") return [`${nameOf(repo.repo)} has no ticket records yet.`];
  if (repo.result === "failed") {
    return [`The records of ${nameOf(repo.repo)} couldn't be loaded: ${repo.error}.`];
  }
  return [];
}

function summaryOf({ tickets, totals: { merged, closed } }: RangeView): string {
  if (tickets.length === 0) return "No tickets to show.";
  return `${counted(tickets.length, "ticket")}: ${merged} merged, ${closed} closed without merging.`;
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
  const hasTickets = view.tickets.length > 0;
  byId("answers", HTMLDivElement).replaceChildren(...(hasTickets ? answersOf(view) : []));
  byId("tickets", HTMLDivElement).hidden = !hasTickets;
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
