import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { test } from "node:test";
import {
  ADRS,
  CLOUD_EDGES,
  CLOUD_NODES,
  LABELS_THAT_MOVE_NO_STATE,
  LOCAL_EDGES,
  LOCAL_NODES,
  RELEASE,
} from "../interface.ts";

const adrFolder = new URL("../../../docs/adr/", import.meta.url);

const adrFiles = readdirSync(adrFolder)
  .filter((file) => /^\d{4}-.*\.md$/.test(file))
  .sort();

const PANELS = [...CLOUD_NODES, ...LOCAL_NODES, RELEASE];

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

const DIAGRAMS = { cloud: [CLOUD_NODES, CLOUD_EDGES], local: [LOCAL_NODES, LOCAL_EDGES] } as const;

for (const [diagram, [nodes, edges]] of Object.entries(DIAGRAMS)) {
  test(`in the ${diagram} diagram, every arrow joins two nodes, and no two nodes share a place`, () => {
    const ids = nodes.map((node) => node.id);
    assert.equal(new Set(ids).size, ids.length);
    const places = nodes.map((node) => `${node.column},${node.row}`);
    assert.equal(new Set(places).size, places.length);
    const loose = edges.filter((edge) => !ids.includes(edge.from) || !ids.includes(edge.to));
    assert.deepEqual(loose, []);
  });

  test(`in the ${diagram} diagram, arrows lead from drafted to every other node`, () => {
    const reached = new Set(["drafted"]);
    for (const id of reached) {
      for (const edge of edges) if (edge.from === id) reached.add(edge.to);
    }
    const unreached = nodes.map((node) => node.id).filter((id) => !reached.has(id));
    assert.deepEqual(unreached, []);
  });
}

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

test("a waiting ticket or PR has an arrow back, and an approved PR one to the merge", () => {
  const arrows = new Set(CLOUD_EDGES.map((edge) => `${edge.from} > ${edge.to}: ${edge.label}`));
  const missing = [
    "blocked > explore: blockers clear",
    "grilling > drafted: new tickets",
    "needs-a-human > implement: human",
    "changes-required > in-review: agent:review",
    "ready-for-human-review > merge: human",
    "in-review > merge: two-way or approved door, small blast radius",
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

test("every node sits in the same place in the cloud and the local diagram", () => {
  const placeOf = (nodes: typeof CLOUD_NODES) =>
    Object.fromEntries(nodes.map(({ id, column, row }) => [id, `${column},${row}`]));
  assert.deepEqual(placeOf(LOCAL_NODES), placeOf(CLOUD_NODES));
});

test("the local diagram shows each node's labels, with sf:local on those the poller runs", () => {
  assert.deepEqual(Object.fromEntries(LOCAL_NODES.map((node) => [node.name, node.labels])), {
    Drafted: [],
    Explore: ["sf:local", "agent:explore", "verdict:already-built"],
    "Easy call": ["verdict:easy-call"],
    "Needs a human": ["verdict:needs-a-human"],
    Blocked: ["verdict:blocked"],
    Grilling: ["agent:grill-with-docs", "grilling:active"],
    Implement: ["sf:local", "agent:implement"],
    "Draft PR": [],
    "In review": ["sf:local", "agent:review"],
    "Ready for human review": [],
    "Changes required": ["review:changes-required"],
    Merge: [],
    Retro: [],
  });
});

test("the local diagram marks every step the cloud factory skips for an sf:local ticket or PR", () => {
  const skipped = (nodes: typeof LOCAL_NODES) =>
    nodes.filter((node) => node.cloudSkips !== undefined).map((node) => node.id);
  assert.deepEqual(skipped(LOCAL_NODES), ["explore", "implement", "in-review", "merge", "retro"]);
  assert.deepEqual(skipped(CLOUD_NODES), []);
  const ownerless = LOCAL_NODES.filter((node) => node.cloudSkips?.includes("sf:local") === false);
  assert.deepEqual(ownerless, []);
});

test("in the local diagram, a human sends a ticket or PR back, merges a reviewed PR and starts the retro", () => {
  const arrows = LOCAL_EDGES.map((edge) => `${edge.from} > ${edge.to}: ${edge.label}`);
  assert.deepEqual(
    arrows.filter((arrow) => /> (merge|retro|explore|in-review):/.test(arrow)),
    [
      "drafted > explore: undefined",
      "blocked > explore: explore again",
      "draft-pr > in-review: undefined",
      "changes-required > in-review: review again",
      "ready-for-human-review > merge: human",
      "merge > retro: human",
    ],
  );
});

test("the local factory's ADRs hang off local nodes, not the release panel", () => {
  const localAdrs = [6, 8, 9, 10, 12, 23, 31];
  const local = new Set(LOCAL_NODES.flatMap((node) => node.adrs));
  const missing = localAdrs.filter((number) => !local.has(number));
  assert.deepEqual(missing, []);
  assert.deepEqual(
    RELEASE.adrs.filter((number) => localAdrs.includes(number)),
    [],
  );
});

const GRILL_BOT_LABELS_ON_2027_01_02 = [
  "accessibility",
  "bug",
  "documentation",
  "duplicate",
  "enhancement",
  "good first issue",
  "help wanted",
  "invalid",
  "question",
  "agent:explore",
  "agent:implement",
  "agent:review",
  "agent:rebase",
  "agent:grill-with-docs",
  "grilling:active",
  "wayfinder:map",
  "wayfinder:grilling",
  "wayfinder:research",
  "wayfinder:prototype",
  "wayfinder:task",
  "sf:local",
  "sf:github",
  "verdict:easy-call",
  "verdict:needs-a-human",
  "verdict:blocked",
  "comment-ratchet",
  "tech-debt",
  "parked",
  "review:changes-required",
  "impact:high",
  "impact:medium",
  "impact:low",
  "effort:M",
  "effort:S",
  "effort:L",
  "retro",
  "factory-aspect:autonomy",
  "factory-aspect:quality",
  "factory-aspect:reliability",
  "factory-aspect:speed",
  "factory-aspect:cost",
  "factory-aspect:security",
  "factory-aspect:legibility",
  "closes-ticket:213",
  "closes-ticket:215",
];

const chips = new Set([...CLOUD_NODES, ...LOCAL_NODES].flatMap((node) => node.labels));
const rowLabels = LABELS_THAT_MOVE_NO_STATE.flatMap((row) => row.labels);
const explained = (label: string): boolean =>
  chips.has(label) || rowLabels.includes(label.replace(/:\d+$/, ":N"));

const LABEL_SCRIPT = [
  "../../../scripts/provision-local-factory-labels.sh",
  /^([^\t\s]+)\t[0-9a-f]{6}\t/gm,
] as const;

const MERGE_STEP_CODE = [
  "../../../sandcastle/use-cases/review/merge-labels.ts",
  /^const \w+ = "([a-z-]+)";$/gm,
] as const;

const provisioned = [
  ["../../../scripts/new-factory-repo.sh", /^([^|\s]+)\|[0-9a-f]{6}\|/gm],
  LABEL_SCRIPT,
  ["../../../.claude/skills/delete-comment/ADOPT.md", /gh label create (\S+)/g],
] as const;

test("every label the grill-bot had on 2027-01-02 is a chip on a node or a row of the label table", () => {
  assert.deepEqual(
    GRILL_BOT_LABELS_ON_2027_01_02.filter((label) => !explained(label)),
    [],
  );
});

test("every ticket label form the glossary names is a row of the label table", () => {
  const glossary = readFileSync(new URL("../../../GLOSSARY.md", import.meta.url), "utf8");
  const entry = /^- \*\*Ticket label\*\*.*$/m.exec(glossary)?.[0] ?? "";
  const forms = [...entry.matchAll(/`([a-z-]+):<N>`/g)].map((match) => `${match[1]}:N`);
  assert.ok(forms.includes("part-of-ticket:N"));
  assert.deepEqual(
    forms.filter((label) => !explained(label)),
    [],
  );
});

const labelsDeclaredIn = ([file, pattern]: readonly [string, RegExp]): string[] => {
  const source = readFileSync(new URL(file, import.meta.url), "utf8");
  const found = [...source.matchAll(pattern)].map((match) => match[1] ?? "");
  assert.ok(found.length > 0, `no label read from ${file}`);
  return found;
};

test("every label the hub provisions in a child repo is a chip or a row of the label table", () => {
  const labels = provisioned.flatMap(labelsDeclaredIn);
  assert.deepEqual(
    labels.filter((label) => !explained(label)),
    [],
  );
});

test("the labels the merge step applies are the ones the map says it does, each provisioned", () => {
  const applied = labelsDeclaredIn(MERGE_STEP_CODE);
  const declared = labelsDeclaredIn(LABEL_SCRIPT);
  const mapped = LABELS_THAT_MOVE_NO_STATE.filter((row) =>
    row.appliedBy.startsWith("The merge step"),
  ).flatMap((row) => row.labels);
  assert.deepEqual(mapped, applied);
  assert.deepEqual(
    applied.filter((label) => !declared.includes(label)),
    [],
  );
});

test("no label is both a chip and a row, no row repeats one, and every row says what and who", () => {
  assert.deepEqual(
    rowLabels.filter((label) => chips.has(label)),
    [],
  );
  assert.equal(new Set(rowLabels).size, rowLabels.length);
  const bare = LABELS_THAT_MOVE_NO_STATE.filter(
    ({ labels, meaning, appliedBy }) => !labels.length || !meaning || !appliedBy,
  );
  assert.deepEqual(bare, []);
});
