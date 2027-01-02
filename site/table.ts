import { html, linkTo } from "./elements.ts";
import { MISSING, TASKS, decimal, dollars, nameOf } from "./labels.ts";
import type { TaskName, Ticket } from "./records/interface.ts";

type Row = { ticket: Ticket; task: TaskName };

type Value = string | number | null;

type Column = {
  title: string;
  kind: "choice" | "number" | "date";
  valuesOf: (row: Row) => Value[];
  cellOf: (row: Row) => Node | string;
};

type Test = (values: Value[]) => boolean;

const dateOf = (finishedAt: string): string =>
  new Date(finishedAt).toLocaleDateString("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

const COMPARISON = /^(<=|>=|<|>|=)?\s*#?\$?(\d+(?:\.\d+)?)$/;
const COMPARE: Record<string, (value: number, limit: number) => boolean> = {
  "<": (value, limit) => value < limit,
  "<=": (value, limit) => value <= limit,
  ">": (value, limit) => value > limit,
  ">=": (value, limit) => value >= limit,
  "=": (value, limit) => value === limit,
};

const choice = (title: string, textsOf: (row: Row) => string[]): Column => ({
  title,
  kind: "choice",
  valuesOf: textsOf,
  cellOf: (row) => textsOf(row).join(", ") || MISSING,
});

const number = (
  title: string,
  valueOf: (row: Row) => number | null,
  cellOf: (row: Row, value: number) => Node | string = (_, value) => decimal(value),
): Column => ({
  title,
  kind: "number",
  valuesOf: (row) => [valueOf(row)],
  cellOf: (row) => {
    const value = valueOf(row);
    return value === null ? MISSING : cellOf(row, value);
  },
});

const COLUMNS: Column[] = [
  choice("Repo", ({ ticket }) => [nameOf(ticket.repo)]),
  number(
    "Ticket",
    ({ ticket }) => ticket.ticket,
    ({ ticket }) => linkTo(ticket.ticket, ticket.ticketUrl),
  ),
  number(
    "PR",
    ({ ticket }) => ticket.pr,
    ({ ticket }) => linkTo(ticket.pr, ticket.prUrl),
  ),
  {
    title: "Finished",
    kind: "date",
    valuesOf: ({ ticket }) => [Date.parse(ticket.finishedAt)],
    cellOf: ({ ticket }) => dateOf(ticket.finishedAt),
  },
  choice("Outcome", ({ ticket }) => [ticket.outcome]),
  number("Stops", ({ ticket, task }) => ticket.tasks[task].numbers.stops),
  choice("Task", ({ task }) => [task]),
  number("Agent minutes", ({ ticket, task }) => ticket.tasks[task].numbers.agent_minutes),
  number(
    "Cost",
    ({ ticket, task }) => ticket.tasks[task].numbers.cost_usd,
    ({ ticket }, value) => `${ticket.costComplete ? "" : "≥ "}${dollars(value)}`,
  ),
  number("Runs", ({ ticket, task }) => ticket.tasks[task].numbers.runs),
  number("Failed runs", ({ ticket, task }) => ticket.tasks[task].numbers.failed_runs),
  choice("Model", ({ ticket, task }) => ticket.tasks[task].models),
];

const CELL_CLASS = { choice: "text wraps", number: "", date: "text" };

const FINISHED = COLUMNS.findIndex(({ kind }) => kind === "date");

const startOfDay = (day: string, daysLater = 0): number => {
  const [year = 0, month = 1, date = 1] = day.split("-").map(Number);
  return new Date(year, month - 1, date + daysLater).getTime();
};

function compared(one: Value, other: Value): number {
  if (typeof one === "number" && typeof other === "number") return one - other;
  return String(one).localeCompare(String(other));
}

function sortedRows(rows: Row[], column: Column, direction: 1 | -1): Row[] {
  const keyOf = (row: Row): Value => column.valuesOf(row)[0] ?? null;
  return rows.toSorted((one, other) => {
    const [first, second] = [keyOf(one), keyOf(other)];
    if (first === null || second === null) return Number(first === null) - Number(second === null);
    return direction * compared(first, second);
  });
}

function numberTest(text: string): Test | undefined {
  const [, operator = "=", limit] = COMPARISON.exec(text) ?? [];
  const compare = COMPARE[operator];
  if (limit === undefined || !compare) return undefined;
  return (values) =>
    values.some((value) => typeof value === "number" && compare(value, Number(limit)));
}

export class TicketTable {
  readonly element: HTMLElement;
  #rows: Row[] = [];
  #sort: { column: number; direction: 1 | -1 } = { column: FINISHED, direction: -1 };
  readonly #tests = new Map<number, Test>();
  readonly #body = html("tbody", "");
  readonly #count = html("p", "count");
  readonly #headers: HTMLTableCellElement[];
  readonly #filters: HTMLElement[];

  constructor() {
    this.#headers = COLUMNS.map((column, index) => this.#headerOf(column, index));
    this.#filters = COLUMNS.map((column, index) => this.#filterOf(column, index));
    this.#count.setAttribute("role", "status");
    const clear = html("button", "", "Clear filters");
    clear.type = "button";
    clear.addEventListener("click", () => this.#clear());
    const head = html(
      "thead",
      "",
      html("tr", "", ...this.#headers),
      html("tr", "filters", ...this.#filters.map((filter) => html("td", "text", filter))),
    );
    this.element = html(
      "section",
      "",
      html("div", "bar", html("h2", "", "Every ticket, by task"), this.#count, clear),
      html("div", "scroll", html("table", "", head, this.#body)),
    );
  }

  show(tickets: Ticket[]): void {
    this.#rows = tickets.flatMap((ticket) => TASKS.map((task) => ({ ticket, task })));
    for (const [index, column] of COLUMNS.entries()) {
      const filter = this.#filters[index];
      if (filter instanceof HTMLSelectElement) this.#offerChoices(filter, column);
    }
    this.#draw();
  }

  #offerChoices(select: HTMLSelectElement, { valuesOf }: Column): void {
    const picked = select.value;
    const values = new Set(this.#rows.flatMap(valuesOf).map(String));
    if (picked) values.add(picked);
    const options = [...values].toSorted().map((value) => new Option(value, value));
    select.replaceChildren(new Option("All", ""), ...options);
    select.value = picked;
  }

  #headerOf({ title, kind }: Column, index: number): HTMLTableCellElement {
    const button = html("button", "sort", title);
    button.type = "button";
    button.addEventListener("click", () => {
      const isReversed = this.#sort.column === index && this.#sort.direction === 1;
      this.#sort = { column: index, direction: isReversed ? -1 : 1 };
      this.#draw();
    });
    const header = html("th", kind === "number" ? "" : "text", button);
    header.scope = "col";
    return header;
  }

  #filterOf(column: Column, index: number): HTMLElement {
    if (column.kind === "choice") return this.#choiceFilter(column, index);
    if (column.kind === "date") return this.#dateFilter(column, index);
    return this.#numberFilter(column, index);
  }

  #choiceFilter({ title }: Column, index: number): HTMLElement {
    const select = html("select", "", new Option("All", ""));
    select.setAttribute("aria-label", `Filter by ${title}`);
    select.addEventListener("change", () => {
      const picked = select.value;
      this.#filter(index, picked ? (values) => values.includes(picked) : undefined);
    });
    return select;
  }

  #numberFilter({ title }: Column, index: number): HTMLElement {
    const input = html("input", "");
    input.placeholder = "3 or >3";
    input.setAttribute(
      "aria-label",
      `Filter by ${title}: a number, or <, <=, > or >= and a number`,
    );
    input.addEventListener("input", () => {
      const text = input.value.trim();
      const test = numberTest(text);
      input.setAttribute("aria-invalid", String(text !== "" && !test));
      this.#filter(index, test);
    });
    return input;
  }

  #dateFilter({ title }: Column, index: number): HTMLElement {
    const [from, to] = ["from", "to"].map((end) => {
      const input = html("input", "");
      input.type = "date";
      input.setAttribute("aria-label", `${title} ${end}`);
      return input;
    }) as [HTMLInputElement, HTMLInputElement];
    const range = html("div", "dates", from, to);
    range.addEventListener("input", () => {
      const first = from.value ? startOfDay(from.value) : Number.NEGATIVE_INFINITY;
      const end = to.value ? startOfDay(to.value, 1) : Number.POSITIVE_INFINITY;
      this.#filter(index, ([time]) => Number(time) >= first && Number(time) < end);
    });
    return range;
  }

  #filter(index: number, test: Test | undefined): void {
    if (test) this.#tests.set(index, test);
    else this.#tests.delete(index);
    this.#draw();
  }

  #clear(): void {
    for (const filter of this.#filters) {
      const fields = filter instanceof HTMLDivElement ? filter.querySelectorAll("input") : [filter];
      for (const field of fields) {
        if (field instanceof HTMLInputElement || field instanceof HTMLSelectElement) {
          field.value = "";
          field.removeAttribute("aria-invalid");
        }
      }
    }
    this.#tests.clear();
    this.#draw();
  }

  #draw(): void {
    const shown = this.#rows.filter((row) =>
      [...this.#tests].every(([index, test]) => test(COLUMNS[index]?.valuesOf(row) ?? [])),
    );
    const { column, direction } = this.#sort;
    const sortBy = COLUMNS[column];
    const rows = sortBy ? sortedRows(shown, sortBy, direction) : shown;
    this.#body.replaceChildren(
      ...rows.map((row) =>
        html(
          "tr",
          "",
          ...COLUMNS.map(({ kind, cellOf }) => html("td", CELL_CLASS[kind], cellOf(row))),
        ),
      ),
    );
    for (const [index, header] of this.#headers.entries()) {
      const order = direction === 1 ? "ascending" : "descending";
      header.setAttribute("aria-sort", index === column ? order : "none");
    }
    this.#count.textContent = `${rows.length} of ${this.#rows.length} rows`;
  }
}
