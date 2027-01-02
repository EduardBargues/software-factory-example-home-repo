import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { byId, linkTo } from "../elements.ts";
import {
  ADRS,
  CLOUD_NODES,
  LABELS_THAT_MOVE_NO_STATE,
  LOCAL_EDGES,
  LOCAL_NODES,
  RELEASE,
} from "../map/interface.ts";
import type { MapNode } from "../map/interface.ts";
import { FakeKeyboardEvent, installPage } from "./fake-dom.ts";
import type { FakeElement } from "./fake-dom.ts";

const element = installPage("map.html");
await import("../map-page.ts");

const panel = element("panel");

const nodesDrawn = (): FakeElement[] =>
  element("diagram").all((each) => each.getAttribute("role") === "button");

function nodeDrawn(name: string): FakeElement {
  const found = nodesDrawn().find((each) => each.getAttribute("aria-label") === name);
  assert.ok(found, `no node ${name} is drawn`);
  return found;
}

const diagramName = (): string | undefined =>
  element("diagram")
    .all((each) => each.tag === "svg")[0]
    ?.getAttribute("aria-label");

const labelsDrawn = (node: FakeElement): string[] =>
  node.all((each) => each.getAttribute("class") === "chip").map((each) => each.text);

const shown = (nodes: MapNode[]) => nodes.map(({ name, labels }) => [name, labels]);

const drawn = () =>
  nodesDrawn().map((node) => [node.getAttribute("aria-label"), labelsDrawn(node)]);

function sectionOfPanel(title: string): string[] | undefined {
  const at = panel.children.findIndex(
    (child) => typeof child !== "string" && child.tag === "h3" && child.text === title,
  );
  const list = panel.children[at + 1];
  if (at < 0 || list === undefined || typeof list === "string") return undefined;
  return list.tag === "ul" ? list.all((each) => each.tag === "li").map((each) => each.text) : [];
}

const adrsListed = (): string[] =>
  (sectionOfPanel("ADRs") ?? []).map((item) => item.slice(0, "ADR-0000".length));

const adrNames = (numbers: number[]): string[] =>
  numbers.map((number) => `ADR-${String(number).padStart(4, "0")}`);

function view(): object {
  return {
    diagram: diagramName(),
    cloudPressed: element("view-cloud").getAttribute("aria-pressed"),
    localPressed: element("view-local").getAttribute("aria-pressed"),
    cloudIntro: !element("intro-cloud").hidden,
    localIntro: !element("intro-local").hidden,
    panel: !panel.hidden,
  };
}

const CLOUD_VIEW = {
  diagram: "A ticket's cycle through the cloud factory",
  cloudPressed: "true",
  localPressed: "false",
  cloudIntro: true,
  localIntro: false,
  panel: false,
};

test("the factory map opens on the cloud diagram", () => {
  assert.deepEqual(view(), CLOUD_VIEW);
  assert.deepEqual(drawn(), shown(CLOUD_NODES));
});

test("the toggle switches to the local diagram and back, closing the panel each time", () => {
  nodeDrawn("Explore").fire("click");
  element("view-local").fire("click");
  assert.deepEqual(view(), {
    diagram: "A ticket's cycle through the local factory",
    cloudPressed: "false",
    localPressed: "true",
    cloudIntro: false,
    localIntro: true,
    panel: false,
  });
  assert.deepEqual(drawn(), shown(LOCAL_NODES));

  nodeDrawn("Explore").fire("click");
  element("view-cloud").fire("click");
  assert.deepEqual(view(), CLOUD_VIEW);
  assert.deepEqual(drawn(), shown(CLOUD_NODES));
});

test("the local diagram dashes each node the cloud skips, says so, and its panel says where", () => {
  element("view-local").fire("click");
  const marked = nodesDrawn()
    .filter((node) => node.classList.contains("skipped") && node.text.includes("cloud skips it"))
    .map((node) => node.getAttribute("aria-label"));
  assert.deepEqual(marked, ["Explore", "Implement", "In review", "Merge", "Retro"]);
  for (const { name, cloudSkips } of LOCAL_NODES) {
    nodeDrawn(name).fire("click");
    assert.deepEqual(
      sectionOfPanel("Where the cloud skips it"),
      cloudSkips === undefined ? undefined : [cloudSkips],
    );
  }
});

test("a node opens its panel, with its ADR links, by click, Enter or space, until closed", () => {
  element("view-local").fire("click");
  const explore = nodeDrawn("Explore");
  const implement = nodeDrawn("Implement");
  const adrsOf = (id: string) => adrNames(LOCAL_NODES.find((node) => node.id === id)?.adrs ?? []);

  explore.fire("click");
  assert.equal(panel.hidden, false);
  assert.deepEqual(adrsListed(), adrsOf("explore"));

  const enter = new FakeKeyboardEvent("Enter");
  implement.fire("keydown", enter);
  assert.equal(enter.prevented, true);
  assert.deepEqual(adrsListed(), adrsOf("implement"));
  assert.equal(implement.classList.contains("selected"), true);
  assert.equal(explore.classList.contains("selected"), false);

  explore.fire("keydown", new FakeKeyboardEvent(" "));
  explore.fire("keydown", new FakeKeyboardEvent("Tab"));
  assert.deepEqual(adrsListed(), adrsOf("explore"));

  const [close] = panel.all((each) => each.tag === "button");
  close?.fire("click");
  assert.equal(panel.hidden, true);
});

test("the release button opens the release panel, and the page lists every ADR", () => {
  element("release").fire("click");
  assert.deepEqual(adrsListed(), adrNames(RELEASE.adrs));
  const items = element("adrs").all((each) => each.tag === "li");
  assert.equal(items.length, ADRS.length);
  assert.equal(
    items.filter((item) => item.className === "superseded").length,
    ADRS.filter((adr) => adr.supersededBy !== undefined).length,
  );
});

test("below the diagrams, a table explains each label that moves no state: what and who", () => {
  const page = readFileSync(new URL("../map.html", import.meta.url), "utf8");
  assert.ok(page.indexOf(`id="diagram"`) < page.indexOf(`id="labels"`));
  const table = element("labels");
  const heads = table.all((each) => each.tag === "th").map((each) => each.text);
  assert.deepEqual(heads, ["Label", "What it means", "Who applies it"]);
  const body = table.all((each) => each.tag === "tbody")[0];
  const cells = (body?.all((each) => each.tag === "tr") ?? []).map((row) =>
    row.all((each) => each.tag === "td").map((cell) => cell.text),
  );
  assert.deepEqual(cells[0]?.[0], "impact:high, impact:medium, impact:low");
  assert.deepEqual(
    cells,
    LABELS_THAT_MOVE_NO_STATE.map(({ labels, meaning, appliedBy }) => [
      labels.join(", "),
      meaning,
      appliedBy,
    ]),
  );
  const codes = body?.all((each) => each.tag === "code").map((each) => each.text);
  assert.deepEqual(
    codes,
    LABELS_THAT_MOVE_NO_STATE.flatMap((row) => row.labels),
  );
});

test("the map fails loudly on an ADR, a node or a page element it doesn't have", () => {
  element("view-local").fire("click");
  const explore = LOCAL_NODES.find((node) => node.id === "explore");
  explore?.adrs.push(9999);
  assert.throws(() => nodeDrawn("Explore").fire("click"), /the map has no ADR-9999/);
  explore?.adrs.pop();

  LOCAL_EDGES.push({ from: "explore", to: "nowhere" });
  assert.throws(() => element("view-local").fire("click"), /the map has no node nowhere/);
  LOCAL_EDGES.pop();

  assert.throws(() => byId("missing", HTMLElement), /the page has no #missing/);
});

test("a link to a ticket or PR is named by its number", () => {
  const url = "https://example.test/pull/7";
  const { href, text } = linkTo(7, url) as unknown as FakeElement;
  assert.deepEqual([href, text], [url, "#7"]);
});
