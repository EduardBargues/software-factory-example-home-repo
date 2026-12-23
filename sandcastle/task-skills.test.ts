import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { exploreJsonSchema } from "./explore-report.ts";
import { retroJsonSchema } from "./retro-report.ts";
import { reviewJsonSchema } from "./review-report.ts";
import { ADAPTER_MAX_LINES, adapterProblems, missingReportFields } from "./task-skills.ts";

const HUB = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (path: string): string => readFileSync(join(HUB, path), "utf8");

const ADAPTERS = [
  { stack: "python", task: "explore" },
  { stack: "python", task: "implement" },
  { stack: "python", task: "review" },
  { stack: "python", task: "retro" },
];

const REPORTS = [
  { skill: "explore", schema: exploreJsonSchema },
  { skill: "review", schema: reviewJsonSchema },
  { skill: "retro", schema: retroJsonSchema },
];

for (const { stack, task } of ADAPTERS) {
  test(`the ${stack} ${task} task prompt is an adapter that names its task skill`, () => {
    assert.deepEqual(adapterProblems(read(`prompts/${stack}/${task}.prompt.md`), task), []);
  });
}

for (const { skill, schema } of REPORTS) {
  test(`the ${skill} skill names every required field of its report schema`, () => {
    assert.deepEqual(missingReportFields(schema, read(`.claude/skills/${skill}/SKILL.md`)), []);
  });
}

test("a skill missing a required field fails, naming it", () => {
  const skill = read(".claude/skills/explore/SKILL.md").replaceAll("`door.type`", "the type");
  assert.deepEqual(missingReportFields(exploreJsonSchema, skill), ["door.type"]);
});

test("a review skill missing a required field fails, naming it", () => {
  const skill = read(".claude/skills/review/SKILL.md").replaceAll(
    "`spec.criteria`",
    "the criteria",
  );
  assert.deepEqual(missingReportFields(reviewJsonSchema, skill), ["spec.criteria"]);
});

test("nested required fields are checked as dotted paths, array items by their own names", () => {
  const schema = JSON.stringify({
    type: "object",
    required: ["a", "b"],
    properties: {
      a: { type: "object", required: ["x"], properties: { x: { type: "string" } } },
      b: {
        type: "array",
        items: { type: "object", required: ["y"], properties: { y: { type: "string" } } },
      },
    },
  });
  assert.deepEqual(missingReportFields(schema, "`a` `b`"), ["a.x", "y"]);
  assert.deepEqual(missingReportFields(schema, "`a` `a.x` `b` `y`"), []);
});

test("a task prompt over the line limit fails", () => {
  const prompt = `Run the \`explore\` skill.\n${"line\n".repeat(ADAPTER_MAX_LINES)}`;
  const problems = adapterProblems(prompt, "explore");
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /has 16 lines \(limit 15\)/);
});

test("a task prompt that does not name its skill fails", () => {
  assert.deepEqual(adapterProblems("Explore the ticket.\n", "explore"), [
    "the explore task prompt does not name its task skill (`explore` skill)",
  ]);
});

test("a retro skill missing a proposal field fails, naming it", () => {
  const skill = read(".claude/skills/retro/SKILL.md").replaceAll("`impact.reason`", "the reason");
  assert.deepEqual(missingReportFields(retroJsonSchema, skill), ["impact.reason"]);
});
