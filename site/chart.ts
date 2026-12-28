import { dateOf, nameOf, written } from "./labels.ts";
import type { Label } from "./labels.ts";
import type { Ticket } from "./records/interface.ts";

export type Line = {
  name: string;
  series: string;
  has: (ticket: Ticket) => boolean;
  valueOf: (ticket: Ticket) => number | null;
};

type Point = { x: number; y: number };

const WIDTH = 360;
const HEIGHT = 150;
const LEFT = 48;
const RIGHT = WIDTH - 10;
const TOP = 12;
const BOTTOM = HEIGHT - 24;

function svg(name: string, attributes: Record<string, string | number>, text = ""): SVGElement {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  element.textContent = text;
  return element;
}

function scaleOf({ isPercentage }: Label, values: number[]): { low: number; high: number } {
  if (isPercentage) {
    return { low: Math.min(90, Math.floor(Math.min(...values) / 10) * 10), high: 100 };
  }
  return { low: 0, high: Math.max(...values) || 1 };
}

function unbrokenLines(points: (Point | null)[]): Point[][] {
  const lines: Point[][] = [[]];
  for (const point of points) {
    if (point) lines.at(-1)?.push(point);
    else lines.push([]);
  }
  return lines.filter(({ length }) => length > 1);
}

function dot(ticket: Ticket, { x, y }: Point, value: string): SVGElement {
  const circle = svg("circle", { cx: x, cy: y, r: 3.5, class: ticket.outcome });
  const about = `${nameOf(ticket.repo)} #${ticket.ticket}, ${dateOf(ticket.finishedAt)}`;
  circle.append(svg("title", {}, `${about}, ${value}`));
  return circle;
}

export function chartOf(
  label: Label,
  tickets: Ticket[],
  lines: Line[],
  isAtLeast: (ticket: Ticket) => boolean,
): SVGElement {
  const values = lines
    .flatMap(({ has, valueOf }) => tickets.filter(has).map(valueOf))
    .filter((value) => value !== null);
  const { low, high } = scaleOf(label, values);
  const step = (RIGHT - LEFT - 12) / Math.max(1, tickets.length - 1);
  const pointOf = (value: number | null, index: number): Point | null => {
    if (value === null) return null;
    const x = tickets.length === 1 ? (LEFT + RIGHT) / 2 : LEFT + 6 + index * step;
    return { x, y: BOTTOM - ((value - low) / (high - low)) * (BOTTOM - TOP) };
  };

  const about = `${label.question} One point per ticket; the table below has the values.`;
  const chart = svg("svg", { viewBox: `0 0 ${WIDTH} ${HEIGHT}`, role: "img", "aria-label": about });
  for (const [value, y] of [
    [high, TOP],
    [low, BOTTOM],
  ] as const) {
    chart.append(
      svg("line", { x1: LEFT, x2: RIGHT, y1: y, y2: y, class: "grid" }),
      svg("text", { x: LEFT - 6, y: y + 4, "text-anchor": "end" }, label.format(value)),
    );
  }
  const [first, last] = [tickets.at(0), tickets.at(-1)];
  if (first) chart.append(svg("text", { x: LEFT, y: HEIGHT - 6 }, dateOf(first.finishedAt)));
  if (last && last !== first) {
    const at = { x: RIGHT, y: HEIGHT - 6, "text-anchor": "end" };
    chart.append(svg("text", at, dateOf(last.finishedAt)));
  }
  for (const { name, series, has, valueOf } of lines) {
    const placed = tickets
      .map((ticket, index) => ({ ticket, point: pointOf(valueOf(ticket), index) }))
      .filter(({ ticket }) => has(ticket));
    const group = svg("g", { class: series });
    for (const line of unbrokenLines(placed.map(({ point }) => point))) {
      group.append(svg("polyline", { points: line.map(({ x, y }) => `${x},${y}`).join(" ") }));
    }
    for (const { ticket, point } of placed) {
      const value = written(label, valueOf(ticket), isAtLeast(ticket));
      if (point) group.append(dot(ticket, point, `${name}: ${value}`));
    }
    chart.append(group);
  }
  return chart;
}
