import { byId, html, svg } from "./elements.ts";
import {
  ADRS,
  CLOUD_EDGES,
  LABELS_THAT_MOVE_NO_STATE,
  CLOUD_NODES,
  LOCAL_EDGES,
  LOCAL_NODES,
  RELEASE,
} from "./map/interface.ts";
import type { Edge, MapNode, Panel } from "./map/interface.ts";

const NODE_WIDTH = 236;
const NODE_HEIGHT = 136;
const COLUMN_GAP = 52;
const ROW_GAP = 44;
const MARGIN = 16;
const ADR_FOLDER =
  "https://github.com/EduardBargues/software-factory-example-home-repo/blob/main/docs/adr/";

type Point = { x: number; y: number };

const leftOf = (node: MapNode): number => MARGIN + node.column * (NODE_WIDTH + COLUMN_GAP);
const topOf = (node: MapNode): number => MARGIN + node.row * (NODE_HEIGHT + ROW_GAP);

function adrName(number: number): string {
  return `ADR-${String(number).padStart(4, "0")}`;
}

function adrLink(number: number): HTMLElement {
  const adr = ADRS.find((each) => each.number === number);
  if (!adr) throw new Error(`the map has no ${adrName(number)}`);
  const link = html("a", "", `${adrName(number)}: ${adr.title}`);
  link.href = `${ADR_FOLDER}${adr.file}`;
  return link;
}

function list(items: (Node | string)[]): HTMLElement {
  if (items.length === 0) return html("p", "muted", "None");
  return html("ul", "", ...items.map((item) => html("li", "", item)));
}

const panel = byId("panel", HTMLElement);

function openPanel(content: Panel): void {
  const sections: [string, (Node | string)[]][] = [
    ["Labels that move it", content.labels.map((label) => html("code", "", label))],
    ...(content.cloudSkips
      ? [["Where the cloud skips it", [content.cloudSkips]] as [string, string[]]]
      : []),
    ["Task skill", [content.skill]],
    ["Brakes", content.brakes],
    ["Gates", content.gates],
    ["Exit conditions", content.exits],
    ["Glossary terms", content.terms],
    ["ADRs", content.adrs.map(adrLink)],
  ];
  const close = html("button", "close", "Close");
  close.type = "button";
  close.addEventListener("click", () => {
    panel.hidden = true;
  });
  panel.replaceChildren(
    html("header", "", html("h2", "", content.name), close),
    ...sections.flatMap(([title, items]) => [html("h3", "", title), list(items)]),
  );
  panel.hidden = false;
}

type Anchor = Point & { dx: number; dy: number };

function anchors(from: MapNode, to: MapNode): [Anchor, Anchor] {
  const middle = (node: MapNode): number => topOf(node) + NODE_HEIGHT / 2;
  const centre = (node: MapNode): number => leftOf(node) + NODE_WIDTH / 2;
  if (to.column > from.column) {
    return [
      { x: leftOf(from) + NODE_WIDTH, y: middle(from), dx: 1, dy: 0 },
      { x: leftOf(to), y: middle(to), dx: -1, dy: 0 },
    ];
  }
  if (to.column === from.column) {
    return [
      { x: centre(from), y: topOf(from) + NODE_HEIGHT, dx: 0, dy: 1 },
      { x: centre(to), y: topOf(to), dx: 0, dy: -1 },
    ];
  }
  return [
    { x: leftOf(from), y: middle(from), dx: -1, dy: 0 },
    { x: centre(to), y: topOf(to) + NODE_HEIGHT, dx: 0, dy: 1 },
  ];
}

function nodeOf(nodes: MapNode[], id: string): MapNode {
  const node = nodes.find((each) => each.id === id);
  if (!node) throw new Error(`the map has no node ${id}`);
  return node;
}

function arrow(edge: Edge, nodes: MapNode[]): SVGElement {
  const from = nodeOf(nodes, edge.from);
  const to = nodeOf(nodes, edge.to);
  const [start, end] = anchors(from, to);
  const pull = Math.max(COLUMN_GAP, Math.hypot(end.x - start.x, end.y - start.y) / 2);
  const first = { x: start.x + start.dx * pull, y: start.y + start.dy * pull };
  const second = { x: end.x + end.dx * pull, y: end.y + end.dy * pull };
  const path = svg("path", {
    class: "edge",
    d: `M${start.x},${start.y} C${first.x},${first.y} ${second.x},${second.y} ${end.x},${end.y}`,
    "marker-end": "url(#arrowhead)",
  });
  if (!edge.label) return path;
  const label = svg(
    "text",
    {
      class: "edge-label",
      x: (start.x + 3 * first.x + 3 * second.x + end.x) / 8,
      y: (start.y + 3 * first.y + 3 * second.y + end.y) / 8 - 6,
      "text-anchor": "middle",
    },
    edge.label,
  );
  return svg("g", {}, path, label);
}

function nodeShape(node: MapNode): SVGElement {
  const x = leftOf(node);
  const y = topOf(node);
  const chips = node.labels.map((label, index) =>
    svg(
      "text",
      { class: "chip", x: x + NODE_WIDTH / 2, y: y + 56 + index * 22, "text-anchor": "middle" },
      label,
    ),
  );
  const group = svg(
    "g",
    { class: "node", tabindex: 0, role: "button", "aria-label": node.name },
    svg("rect", { x, y, width: NODE_WIDTH, height: NODE_HEIGHT, rx: 10 }),
    svg(
      "text",
      { class: "name", x: x + NODE_WIDTH / 2, y: y + 30, "text-anchor": "middle" },
      node.name,
    ),
    ...chips,
    ...(node.cloudSkips
      ? [
          svg(
            "text",
            {
              class: "skip",
              x: x + NODE_WIDTH / 2,
              y: y + NODE_HEIGHT - 12,
              "text-anchor": "middle",
            },
            "cloud skips it",
          ),
        ]
      : []),
  );
  if (node.cloudSkips) group.classList.add("skipped");
  const open = (): void => {
    for (const each of document.querySelectorAll(".node.selected"))
      each.classList.remove("selected");
    group.classList.add("selected");
    openPanel(node);
  };
  group.addEventListener("click", open);
  group.addEventListener("keydown", (event) => {
    if (event instanceof KeyboardEvent && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      open();
    }
  });
  return group;
}

function diagram(nodes: MapNode[], edges: Edge[], label: string): SVGElement {
  const columns = Math.max(...nodes.map((node) => node.column)) + 1;
  const rows = Math.max(...nodes.map((node) => node.row)) + 1;
  const width = 2 * MARGIN + columns * NODE_WIDTH + (columns - 1) * COLUMN_GAP;
  const height = 2 * MARGIN + rows * NODE_HEIGHT + (rows - 1) * ROW_GAP;
  const arrowhead = svg(
    "marker",
    {
      id: "arrowhead",
      viewBox: "0 0 10 10",
      refX: 9,
      refY: 5,
      markerWidth: 8,
      markerHeight: 8,
      orient: "auto",
    },
    svg("path", { d: "M0,0 L10,5 L0,10 z" }),
  );
  return svg(
    "svg",
    {
      viewBox: `0 0 ${width} ${height}`,
      role: "group",
      "aria-label": label,
    },
    svg("defs", {}, arrowhead),
    ...edges.map((edge) => arrow(edge, nodes)),
    ...nodes.map(nodeShape),
  );
}

function adrIndex(): HTMLElement {
  return html(
    "ol",
    "",
    ...ADRS.map((adr) => {
      const item = html("li", "", adrLink(adr.number));
      if (adr.supersededBy !== undefined) {
        item.className = "superseded";
        item.append(" (superseded by ", adrLink(adr.supersededBy), ")");
      }
      return item;
    }),
  );
}

function labelTable(): HTMLElement {
  const cell = (...children: (Node | string)[]) => html("td", "text wraps", ...children);
  return html(
    "table",
    "",
    html(
      "thead",
      "",
      html(
        "tr",
        "",
        ...["Label", "What it means", "Who applies it"].map((title) => html("th", "text", title)),
      ),
    ),
    html(
      "tbody",
      "",
      ...LABELS_THAT_MOVE_NO_STATE.map(({ labels, meaning, appliedBy }) =>
        html(
          "tr",
          "",
          cell(
            ...labels.flatMap((label, index) => [
              ...(index ? [", "] : []),
              html("code", "", label),
            ]),
          ),
          cell(meaning),
          cell(appliedBy),
        ),
      ),
    ),
  );
}

const VIEWS = {
  cloud: {
    nodes: CLOUD_NODES,
    edges: CLOUD_EDGES,
    label: "A ticket's cycle through the cloud factory",
  },
  local: {
    nodes: LOCAL_NODES,
    edges: LOCAL_EDGES,
    label: "A ticket's cycle through the local factory",
  },
};

type View = keyof typeof VIEWS;
const VIEW_NAMES = Object.keys(VIEWS) as View[];

function show(view: View): void {
  const { nodes, edges, label } = VIEWS[view];
  byId("diagram", HTMLDivElement).replaceChildren(diagram(nodes, edges, label));
  panel.hidden = true;
  for (const each of VIEW_NAMES) {
    byId(`view-${each}`, HTMLButtonElement).setAttribute("aria-pressed", String(each === view));
    byId(`intro-${each}`, HTMLParagraphElement).hidden = each !== view;
  }
}

for (const view of VIEW_NAMES) {
  byId(`view-${view}`, HTMLButtonElement).addEventListener("click", () => show(view));
}
show("cloud");
byId("release", HTMLButtonElement).addEventListener("click", () => openPanel(RELEASE));
byId("labels", HTMLElement).append(labelTable());
byId("adrs", HTMLElement).append(adrIndex());
