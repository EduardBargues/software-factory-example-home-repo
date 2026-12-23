export const ADAPTER_MAX_LINES = 15;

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

export function missingReportFields(jsonSchema: string, skill: string): string[] {
  return requiredFields(JSON.parse(jsonSchema) as JsonSchema).filter(
    (field) => !skill.includes(`\`${field}\``),
  );
}

export function adapterProblems(
  prompt: string,
  task: string,
  maxLines: number = ADAPTER_MAX_LINES,
): string[] {
  const problems: string[] = [];
  const lines = prompt.trimEnd().split("\n").length;
  if (lines > maxLines) {
    problems.push(
      `the ${task} task prompt has ${lines} lines (limit ${maxLines}): move procedure into the \`${task}\` skill`,
    );
  }
  if (!prompt.includes(`\`${task}\` skill`)) {
    problems.push(`the ${task} task prompt does not name its task skill (\`${task}\` skill)`);
  }
  return problems;
}
