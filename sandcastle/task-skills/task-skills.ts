import { readFileSync } from "node:fs";
import { join } from "node:path";
import { exploreJsonSchema } from "../explore-report.ts";
import { retroJsonSchema } from "../retro-report.ts";
import { reviewJsonSchema } from "../review-report.ts";

const PROMPT_MAX_LINES = 15;

const PROMPTS = [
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

type JsonSchema = {
  type?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
};

function requiredFields(schema: JsonSchema, prefix = ""): string[] {
  if (schema.type === "array" && schema.items) return requiredFields(schema.items);
  if (schema.type !== "object" || !schema.properties) return [];
  return (schema.required ?? []).flatMap((name) => {
    const path = prefix ? `${prefix}.${name}` : name;
    const child = schema.properties?.[name] ?? {};
    return [path, ...requiredFields(child, path)];
  });
}

function skillProblems(hub: string, skill: string, jsonSchema: string): string[] {
  const path = `.claude/skills/${skill}/SKILL.md`;
  const text = readFileSync(join(hub, path), "utf8");
  return requiredFields(JSON.parse(jsonSchema) as JsonSchema)
    .filter((field) => !text.includes(`\`${field}\``))
    .map((field) => `${path}: the skill does not name the required report field \`${field}\``);
}

function promptProblems(hub: string, stack: string, task: string): string[] {
  const path = `prompts/${stack}/${task}.prompt.md`;
  const text = readFileSync(join(hub, path), "utf8");
  const problems: string[] = [];
  const lines = text.trimEnd().split("\n").length;
  if (lines > PROMPT_MAX_LINES) {
    problems.push(
      `${path}: the task prompt has ${lines} lines (limit ${PROMPT_MAX_LINES}): move procedure into the \`${task}\` skill`,
    );
  }
  if (!text.includes(`\`${task}\` skill`)) {
    problems.push(`${path}: the task prompt does not name its task skill (\`${task}\` skill)`);
  }
  return problems;
}

export function checkTaskSkills(hub: string, print: (line: string) => void): number {
  const problems = [
    ...PROMPTS.flatMap(({ stack, task }) => promptProblems(hub, stack, task)),
    ...REPORTS.flatMap(({ skill, schema }) => skillProblems(hub, skill, schema)),
  ];
  for (const problem of problems) print(problem);
  return problems.length > 0 ? 1 : 0;
}
