import { shareBar, splitBar, trendOf, weeklyBars } from "./chart.ts";
import { html } from "./elements.ts";
import {
  DEFECT_RATE,
  LABELS,
  MISSING,
  TASKS,
  TASK_LABELS,
  IN_FLIGHT,
  SUCCESS_RATE,
  TIME_LABELS,
  counted,
  decimal,
  dollars,
  duration,
  written,
} from "./labels.ts";
import type { Label } from "./labels.ts";
import { successHeadline } from "./success-headline.ts";
import type {
  Compared,
  Figure,
  RangeView,
  TaskName,
  TaskNumberName,
  TimePart,
  Totals,
} from "./records/interface.ts";

const TASK_NUMBERS = Object.keys(TASK_LABELS) as TaskNumberName[];
const TIME_PARTS = Object.keys(TIME_LABELS) as TimePart[];
const TIME_SERIES: Record<TimePart, string> = {
  before_start: "series-idle",
  working: "series-2",
  waiting_for_human: "series-1",
  between_runs: "series-4",
};

const spent = ({ figure, isAtLeast }: Figure): string =>
  figure === null ? MISSING : `${isAtLeast ? "≥ " : ""}${dollars(figure)}`;

function card(question: string, answer: string, note: string, ...content: Node[]): HTMLElement {
  const title = html("h2", "", question);
  const headline = html("p", "figure", answer, " ", html("span", "unit", note));
  return html("section", "answer", title, headline, ...content);
}

function tableOf(headings: string[], rows: HTMLElement[]): HTMLElement {
  const cells = headings.map((heading, index) => {
    const cell = html("th", index === 0 ? "text" : "", heading);
    cell.scope = "col";
    return cell;
  });
  const head = html("thead", "", html("tr", "", ...cells));
  return html("div", "scroll", html("table", "", head, html("tbody", "", ...rows)));
}

function rowHeading(text: string): HTMLElement {
  const heading = html("th", "text", text);
  heading.scope = "row";
  return heading;
}

function changeOf(label: Label, { figure, before }: Compared): "better" | "worse" | "same" | null {
  const then = before?.figure ?? null;
  if (figure === null || then === null) return null;
  if (label.format(figure) === label.format(then)) return "same";
  return figure > then === label.isHigherBetter ? "better" : "worse";
}

function changeText(label: Label, number: Compared): string {
  const change = changeOf(label, number);
  if (!change) return MISSING;
  if (change === "same") return "same";
  const difference = Number(number.figure) - Number(number.before?.figure);
  const size = Math.abs(difference);
  const amount = label.isPercentage ? `${decimal(size)} points` : label.format(size);
  return `${difference > 0 ? "↑" : "↓"} ${amount}, ${change}`;
}

function comparedCells(heading: string, label: Label, number: Compared): HTMLElement[] {
  const { figure, isAtLeast, before } = number;
  return [
    rowHeading(heading),
    html("td", "", written(label, before?.figure ?? null, before?.isAtLeast)),
    html("td", "now", written(label, figure, isAtLeast)),
    html("td", changeOf(label, number) ?? "", changeText(label, number)),
  ];
}

function isItBetter({ numbers, ticketsBefore, tickets }: RangeView): HTMLElement {
  const changes = numbers.map((number) => changeOf(LABELS[number.name], number));
  const [better, worse] = ["better", "worse"].map(
    (each) => changes.filter((change) => change === each).length,
  );
  const comparable = changes.filter((change) => change !== null).length;
  const answer = comparable > 0 ? `${better} better, ${worse} worse` : "Too early to tell";
  const note =
    ticketsBefore > 0
      ? `last ${counted(tickets.length, "ticket")} against the ${ticketsBefore} before`
      : "there are no earlier tickets to compare with";
  const rows = numbers.map((number) => {
    const label = LABELS[number.name];
    const trend = trendOf(
      tickets.map((ticket) => ticket.numbers[number.name]),
      `${label.name}, ticket by ticket`,
    );
    return html("tr", "", ...comparedCells(label.name, label, number), html("td", "", trend));
  });
  const table = tableOf(["Number", "Before", "Now", "Change", "Ticket by ticket"], rows);
  return card("Is the factory getting better?", answer, note, table);
}

function whereItGoes({ taskNumbers, taskModels }: RangeView): HTMLElement {
  const figureOf = (name: TaskNumberName, task: TaskName): Figure =>
    taskNumbers
      .find((number) => number.name === name)
      ?.byTask.find((each) => each.task === task) ?? { figure: null, isAtLeast: false };
  const shareOf = (name: TaskNumberName, task: TaskName): number => {
    const total = TASKS.reduce((sum, each) => sum + (figureOf(name, each).figure ?? 0), 0);
    return total > 0 ? (figureOf(name, task).figure ?? 0) / total : 0;
  };
  const [costliest = "explore"] = TASKS.toSorted(
    (one, other) => shareOf("cost_usd", other) - shareOf("cost_usd", one),
  );
  const share = shareOf("cost_usd", costliest);
  const rows = taskModels.map(({ task, models }, index) => {
    const cells = TASK_NUMBERS.map((name) => {
      const { figure, isAtLeast } = figureOf(name, task);
      const value = written(TASK_LABELS[name], figure, isAtLeast);
      return html("td", "", value, shareBar(shareOf(name, task), `series-${index + 2}`));
    });
    return html(
      "tr",
      "",
      rowHeading(task),
      ...cells,
      html("td", "wraps", models.join(", ") || MISSING),
    );
  });
  const headings = ["Task", ...TASK_NUMBERS.map((name) => TASK_LABELS[name].name), "Models"];
  return card(
    "Which task uses or wastes the most?",
    share > 0 ? costliest : MISSING,
    share > 0 ? `takes ${Math.round(share * 100)}% of the dollars` : "no costs yet",
    tableOf(headings, rows),
  );
}

function howOftenItWorks({ successRates }: RangeView): HTMLElement {
  const rows = successRates.map((rate) =>
    html("tr", "", ...comparedCells(rate.task, SUCCESS_RATE, rate)),
  );
  const [answer, note] = successHeadline(successRates) ?? [MISSING, "no runs recorded yet"];
  return card(
    "How often does each task give a usable result?",
    answer,
    note,
    tableOf(["Task", "Before", "Now", "Change"], rows),
  );
}

function howOftenItBreaks({ defectRate }: RangeView): HTMLElement {
  return card(
    "How often does a merged ticket cause a bug?",
    written(DEFECT_RATE, defectRate.figure),
    "of the merged tickets are named as the cause of a bug ticket",
    tableOf(
      ["Number", "Before", "Now", "Change"],
      [html("tr", "", ...comparedCells(DEFECT_RATE.name, DEFECT_RATE, defectRate))],
    ),
  );
}

const aloneShare = ({ withoutHuman, stopsKnown }: Totals): number | null =>
  stopsKnown > 0 ? (withoutHuman / stopsKnown) * 100 : null;

function withoutMe({ totals, weeks }: RangeView): HTMLElement {
  const question = "How many tickets go through without me?";
  const share = aloneShare(totals);
  const chart = weeklyBars(
    weeks,
    "series-0",
    question,
    (week) => ({
      value: aloneShare(week),
      label: week.stopsKnown > 0 ? `${week.withoutHuman} of ${week.stopsKnown}` : MISSING,
    }),
    100,
  );
  return card(
    question,
    share === null ? MISSING : `${Math.round(share)}%`,
    `${totals.withoutHuman} of ${counted(totals.stopsKnown, "ticket")} merged without a stop`,
    chart,
  );
}

function forTheMoney({ totals, weeks }: RangeView): HTMLElement {
  const question = "What do I get for the money?";
  const { merged, cost } = totals;
  const each = {
    ...cost,
    figure: merged > 0 && cost.figure !== null ? cost.figure / merged : null,
  };
  const chart = weeklyBars(
    weeks,
    "series-3",
    `${question} Dollars and merged tickets.`,
    (week) => ({
      value: week.cost.figure,
      label: weeks.length > 5 ? `${week.merged}` : `${spent(week.cost)}, ${week.merged} merged`,
    }),
  );
  const caption =
    weeks.length > 5
      ? "Dollars per week. The number on a bar is the tickets merged that week."
      : "Dollars and merged tickets per week.";
  return card(
    question,
    `${counted(merged, "ticket")} merged`,
    `for ${spent(cost)}, or ${spent(each)} each`,
    html("p", "unit", caption),
    chart,
  );
}

function howLong({ timeToMerge }: RangeView): HTMLElement {
  const question = "How long from asking to merged?";
  if (!timeToMerge) return card(question, MISSING, "no ticket here has its time recorded yet");
  const { tickets, averageMinutes } = timeToMerge;
  const total = TIME_PARTS.reduce((sum, part) => sum + averageMinutes[part], 0);
  const parts = TIME_PARTS.map((part) => {
    const minutes = averageMinutes[part];
    const share = Math.round((minutes / (total || 1)) * 100);
    const about = `${TIME_LABELS[part]}: ${duration(minutes)} (${share}%)`;
    return { series: TIME_SERIES[part], amount: minutes, about };
  });
  const legend = parts.map(({ series, about }) =>
    html("li", series, html("span", "swatch"), about),
  );
  return card(
    question,
    duration(total),
    `on average, over ${counted(tickets, "merged ticket")}`,
    splitBar(parts, `${question} ${parts.map(({ about }) => about).join(", ")}`),
    html("ul", "legend", ...legend),
  );
}

function inFlight({ runsInFlight: weeks, highestInFlight }: RangeView): HTMLElement {
  const question = "How many runs are in flight at once?";
  const chart = weeklyBars(weeks, "series-5", question, ({ runsInFlight }) => ({
    value: runsInFlight,
    label: runsInFlight === null ? MISSING : `${runsInFlight}`,
  }));
  const { figure } = highestInFlight;
  const change = changeOf(IN_FLIGHT, highestInFlight);
  const against = change
    ? `, ${changeText(IN_FLIGHT, highestInFlight)} ${change === "same" ? "as" : "than"} before`
    : "";
  const [answer, note] =
    figure === null
      ? [MISSING, "no week here has its run times yet"]
      : [`${figure} at once`, `at the highest weekly peak${against}`];
  return card(question, answer, note, chart);
}

export const answersOf = (view: RangeView): HTMLElement[] => [
  isItBetter(view),
  whereItGoes(view),
  howOftenItWorks(view),
  howOftenItBreaks(view),
  withoutMe(view),
  forTheMoney(view),
  howLong(view),
  inFlight(view),
];
