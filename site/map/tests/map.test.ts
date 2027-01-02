import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { ADRS, CLOUD_EDGES, CLOUD_NODES, RELEASE } from "../interface.ts";

const adrFolder = new URL("../../../docs/adr/", import.meta.url);

const adrFiles = readdirSync(adrFolder)
  .filter((file) => /^\d{4}-.*\.md$/.test(file))
  .sort();

const PANELS = [...CLOUD_NODES, RELEASE];

const onDisk = adrFiles.map((file) => {
  const text = readFileSync(new URL(file, adrFolder), "utf8");
  const title = (text.match(/^# (.*)$/m)?.[1] ?? "")
    .replace(/^ADR-\d{4} — /, "")
    .replaceAll("`", "");
  const successor = text.match(
    /^(?:> \*\*Superseded\*\*.*?\[|- \*\*Superseded by:\*\*.*?\[|status:.*superseded by )ADR-(\d{4})/m,
  )?.[1];
  return {
    number: Number(file.slice(0, 4)),
    file,
    title,
    ...(successor ? { supersededBy: Number(successor) } : {}),
  };
});

test("the ADR index lists every ADR in docs/adr, with its title and successor", () => {
  assert.deepEqual(ADRS, onDisk);
});

test("every ADR that isn't superseded is linked from a node or the release panel", () => {
  const linked = new Set(PANELS.flatMap((panel) => panel.adrs));
  const unlinked = onDisk
    .filter((adr) => adr.supersededBy === undefined && !linked.has(adr.number))
    .map((adr) => adr.file);
  assert.deepEqual(unlinked, []);
});

test("every node links only ADRs that exist and aren't superseded", () => {
  const live = new Set(
    onDisk.filter((adr) => adr.supersededBy === undefined).map((adr) => adr.number),
  );
  const broken = PANELS.flatMap((panel) =>
    panel.adrs.filter((number) => !live.has(number)).map((number) => `${panel.id}: ${number}`),
  );
  assert.deepEqual(broken, []);
});

test("every arrow joins two nodes, and no two nodes share a place", () => {
  const ids = CLOUD_NODES.map((node) => node.id);
  assert.equal(new Set(ids).size, ids.length);
  const places = CLOUD_NODES.map((node) => `${node.column},${node.row}`);
  assert.equal(new Set(places).size, places.length);
  const loose = CLOUD_EDGES.filter((edge) => !ids.includes(edge.from) || !ids.includes(edge.to));
  assert.deepEqual(loose, []);
});

test("the diagram shows every node of a ticket's cycle, with the labels that move each", () => {
  assert.deepEqual(Object.fromEntries(CLOUD_NODES.map((node) => [node.name, node.labels])), {
    Drafted: [],
    Explore: ["agent:explore", "verdict:already-built"],
    "Easy call": ["verdict:easy-call"],
    "Needs a human": ["verdict:needs-a-human"],
    Blocked: ["verdict:blocked"],
    Grilling: ["agent:grill-with-docs", "grilling:active"],
    Implement: ["agent:implement"],
    "Draft PR": [],
    "In review": ["agent:review"],
    "Ready for human review": [],
    "Changes required": ["review:changes-required"],
    Merge: [],
    Retro: [],
  });
});

test("arrows lead from drafted to every other node", () => {
  const reached = new Set(["drafted"]);
  for (const id of reached) {
    for (const edge of CLOUD_EDGES) if (edge.from === id) reached.add(edge.to);
  }
  const unreached = CLOUD_NODES.map((node) => node.id).filter((id) => !reached.has(id));
  assert.deepEqual(unreached, []);
});

test("a waiting ticket or PR has an arrow back, and an approved PR one to the merge", () => {
  const arrows = new Set(CLOUD_EDGES.map((edge) => `${edge.from} > ${edge.to}: ${edge.label}`));
  const missing = [
    "blocked > explore: blockers clear",
    "grilling > drafted: new tickets",
    "needs-a-human > implement: human",
    "changes-required > in-review: agent:review",
    "ready-for-human-review > merge: human",
    "in-review > merge: two-way or approved door",
  ].filter((arrow) => !arrows.has(arrow));
  assert.deepEqual(missing, []);
});

test("every panel has a task skill, exit conditions, glossary terms and ADRs to show", () => {
  const bare = PANELS.flatMap(({ id, skill, exits, terms, adrs }) =>
    Object.entries({ skill, exits, terms, adrs })
      .filter(([, value]) => value.length === 0)
      .map(([part]) => `${id}: ${part}`),
  );
  assert.deepEqual(bare, []);
});

test("every term a panel names is a glossary entry", () => {
  const glossary = readFileSync(new URL("../../../GLOSSARY.md", import.meta.url), "utf8");
  const entries = new Set(
    [...glossary.matchAll(/^- \*\*(.+?)\*\*/gm)].map((entry) => entry[1]?.replaceAll("`", "")),
  );
  const unknown = PANELS.flatMap((panel) => panel.terms).filter((term) => !entries.has(term));
  assert.deepEqual(unknown, []);
});
