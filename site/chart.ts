import type { Week } from "./records/interface.ts";

type Point = { x: number; y: number };

export type WeekBar = { value: number | null; label: string };

export type Part = { series: string; amount: number; about: string };

const WIDTH = 360;
const HEIGHT = 170;
const TOP = 18;
const BOTTOM = HEIGHT - 22;
const MOST_LABELS = 10;

function svg(name: string, attributes: Record<string, string | number>, text = ""): SVGElement {
  const element = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, String(value));
  element.textContent = text;
  return element;
}

const drawing = (name: string, width: number, height: number, about: string): SVGElement =>
  svg("svg", { viewBox: `0 0 ${width} ${height}`, class: name, role: "img", "aria-label": about });

function unbrokenLines(points: (Point | null)[]): Point[][] {
  const lines: Point[][] = [[]];
  for (const point of points) {
    if (point) lines.at(-1)?.push(point);
    else lines.push([]);
  }
  return lines.filter(({ length }) => length > 0);
}

export function trendOf(values: (number | null)[], about: string): SVGElement {
  const [width, height, edge] = [160, 32, 4];
  const known = values.filter((value) => value !== null);
  const [low, high] = [Math.min(...known), Math.max(...known)];
  const step = (width - 2 * edge) / Math.max(1, values.length - 1);
  const points = values.map((value, index) => {
    if (value === null) return null;
    const share = high === low ? 0.5 : (value - low) / (high - low);
    return { x: edge + index * step, y: height - edge - share * (height - 2 * edge) };
  });
  const trend = drawing("trend series-0", width, height, about);
  for (const line of unbrokenLines(points)) {
    const [only] = line;
    if (line.length === 1 && only) trend.append(svg("circle", { cx: only.x, cy: only.y, r: 2.5 }));
    else trend.append(svg("polyline", { points: line.map(({ x, y }) => `${x},${y}`).join(" ") }));
  }
  return trend;
}

const shortDate = (day: string): string =>
  new Date(day).toLocaleDateString("en", { day: "numeric", month: "short", timeZone: "UTC" });

export function weeklyBars(
  weeks: Week[],
  series: string,
  about: string,
  barOf: (week: Week) => WeekBar,
  top?: number,
): SVGElement {
  const bars = weeks.map((week) => ({ ...barOf(week), monday: week.monday }));
  const high = top ?? (Math.max(...bars.map(({ value }) => value ?? 0)) || 1);
  const step = WIDTH / Math.max(4, bars.length);
  const chart = drawing(series, WIDTH, HEIGHT, `${about} One bar per week.`);
  chart.append(svg("line", { x1: 0, x2: WIDTH, y1: BOTTOM, y2: BOTTOM, class: "grid" }));
  const labelEvery = Math.ceil(bars.length / 6);
  for (const [index, { value, label, monday }] of bars.entries()) {
    const middle = (index + 0.5) * step;
    const at = { x: middle, "text-anchor": "middle" };
    const height = ((value ?? 0) / high) * (BOTTOM - TOP);
    const width = Math.min(48, step * 0.75);
    const bar = svg("rect", { x: middle - width / 2, y: BOTTOM - height, width, height });
    bar.append(svg("title", {}, `Week of ${shortDate(monday)}: ${label}`));
    chart.append(bar);
    if (bars.length <= MOST_LABELS) {
      chart.append(svg("text", { ...at, y: BOTTOM - height - 5 }, label));
    }
    if (index % labelEvery === 0) {
      chart.append(svg("text", { ...at, y: HEIGHT - 6 }, shortDate(monday)));
    }
  }
  return chart;
}

export function splitBar(parts: Part[], about: string): SVGElement {
  const total = parts.reduce((sum, { amount }) => sum + amount, 0) || 1;
  const chart = drawing("split", WIDTH, 28, about);
  let x = 0;
  for (const { series, amount, about: title } of parts) {
    const width = (amount / total) * WIDTH;
    const part = svg("rect", { x, y: 0, width, height: 28, class: series });
    part.append(svg("title", {}, title));
    chart.append(part);
    x += width;
  }
  return chart;
}

export function shareBar(share: number, series: string): SVGElement {
  const bar = svg("svg", {
    viewBox: "0 0 100 6",
    preserveAspectRatio: "none",
    class: `share ${series}`,
    "aria-hidden": "true",
  });
  bar.append(svg("rect", { x: 0, y: 0, width: share * 100, height: 6 }));
  return bar;
}
