import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import { ADRS, CLOUD_EDGES, CLOUD_NODES, RELEASE } from "../interface.ts";

const adrFolder = new URL("../../../docs/adr/", import.meta.url);

const adrFiles = readdirSync(adrFolder)
  .filter((file) => /^\d{4}-.*\.md$/.test(file))
  .sort();

const onDisk = adrFiles.map((file) => {
  const text = readFileSync(new URL(file, adrFolder), "utf8");
  const title = (text.match(/^# (.*)$/m)?.[1] ?? "").replace(/^ADR-\d{4} — /, "");
  const successor = text.match(
    /^(?:> \*\*Superseded\*\*.*?\[|status:.*superseded by )ADR-(\d{4})/m,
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

test("every ADR that isn't superseded is linked from a node of the factory map", () => {
  const linked = new Set([...CLOUD_NODES, RELEASE].flatMap((panel) => panel.adrs));
  const unlinked = onDisk
    .filter((adr) => adr.supersededBy === undefined && !linked.has(adr.number))
    .map((adr) => adr.file);
  assert.deepEqual(unlinked, []);
});

test("every node links only ADRs that exist and aren't superseded", () => {
  const live = new Set(
    onDisk.filter((adr) => adr.supersededBy === undefined).map((adr) => adr.number),
  );
  const broken = [...CLOUD_NODES, RELEASE].flatMap((panel) =>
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
