import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { exploreJsonSchema, retroJsonSchema, reviewJsonSchema } from "../interface.ts";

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
  // Stryker disable next-line ArrayDeclaration: every object in the three report schemas lists its required fields
  return (schema.required ?? []).flatMap((name) => {
    const path = prefix ? `${prefix}.${name}` : name;
    const child = schema.properties?.[name] ?? {};
    return [path, ...requiredFields(child, path)];
  });
}

function fileProblems(hub: string, path: string, broken: (text: string) => string[]): string[] {
  const file = join(hub, path);
  if (!existsSync(file)) return [`${path}: the file is missing`];
  return broken(readFileSync(file, "utf8")).map((problem) => `${path}: ${problem}`);
}

function skillProblems(hub: string, skill: string, jsonSchema: string): string[] {
  return fileProblems(hub, `.claude/skills/${skill}/SKILL.md`, (text) =>
    requiredFields(JSON.parse(jsonSchema) as JsonSchema)
      .filter((field) => !text.includes(`\`${field}\``))
      .map((field) => `the skill does not name the required report field \`${field}\``),
  );
}

function promptProblems(hub: string, stack: string, task: string): string[] {
  return fileProblems(hub, `prompts/${stack}/${task}.prompt.md`, (text) => {
    const problems: string[] = [];
    const lines = text.trimEnd().split("\n").length;
    if (lines > PROMPT_MAX_LINES) {
      problems.push(
        `the task prompt has ${lines} lines (limit ${PROMPT_MAX_LINES}): move procedure into the \`${task}\` skill`,
      );
    }
    if (!text.includes(`\`${task}\` skill`)) {
      problems.push(`the task prompt does not name its task skill (\`${task}\` skill)`);
    }
    return problems;
  });
}

export function checkTaskSkills(hub: string, print: (line: string) => void): number {
  const problems = [
    ...PROMPTS.flatMap(({ stack, task }) => promptProblems(hub, stack, task)),
    ...REPORTS.flatMap(({ skill, schema }) => skillProblems(hub, skill, schema)),
  ];
  for (const problem of problems) print(problem);
  return problems.length > 0 ? 1 : 0;
}
