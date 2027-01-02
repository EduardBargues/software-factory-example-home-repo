import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const WHOLE_SETTINGS = "(report)";

const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const issuePath = (path: readonly PropertyKey[]): string =>
  path.map((k, i) => (typeof k === "number" ? `[${k}]` : `${i ? "." : ""}${String(k)}`)).join("") ||
  WHOLE_SETTINGS;

const zodErrors = (error: z.ZodError): string[] =>
  error.issues.map((i) => `${issuePath(i.path)}: ${i.message}`);

type PermissionMode = "plan" | "acceptEdits";

export type ClaudeSettings = {
  model: string;
  permissionMode: PermissionMode;
  allowedTools: readonly string[];
  deniedTools: readonly string[];
  maxTurns: number;
};

type RunKind = "local" | "cloud";
type Environment = Readonly<Record<string, string | undefined>>;

const SETTINGS_FILE = fileURLToPath(new URL("./settings.json", import.meta.url));
const TURN_LIMIT_OVERRIDES = ["implement", "review", "retro"];

const model = z.string().regex(/^\S+$/, "must be a model id");
const tools = z.array(z.string().regex(/^\S.*$/, "must be a tool name on one line")).min(1);
const maxTurns = z.int().min(1);

const taskSettings = z.strictObject({
  model: z.union([model, z.strictObject({ local: model, cloud: model })], {
    error: "must be a model id, or one for `local` and one for `cloud`",
  }),
  permission_mode: z.enum(["plan", "acceptEdits"]),
  allowed_tools: tools,
  denied_tools: tools,
  max_turns: maxTurns,
});

function tasksIn(file: string): Map<string, unknown> {
  try {
    // Stryker disable next-line StringLiteral: JSON.parse reads the Buffer the same
    const tasks = z.record(z.string(), z.unknown()).parse(JSON.parse(readFileSync(file, "utf8")));
    return new Map(Object.entries(tasks));
  } catch (error) {
    throw new Error(`can't read the Claude settings in ${file}: ${messageOf(error)}`);
  }
}

function settingsFor(task: string, kind: RunKind, file: string): ClaudeSettings {
  const tasks = tasksIn(file);
  if (!tasks.has(task)) throw new Error(`${file} has no settings for the task '${task}'`);
  const parsed = taskSettings.safeParse(tasks.get(task));
  if (!parsed.success) {
    throw new Error(
      `invalid Claude settings for ${task} in ${file}: ${zodErrors(parsed.error).join("; ")}`,
    );
  }
  const found = parsed.data;
  return {
    model: typeof found.model === "string" ? found.model : found.model[kind],
    permissionMode: found.permission_mode,
    allowedTools: found.allowed_tools,
    deniedTools: found.denied_tools,
    maxTurns: found.max_turns,
  };
}

function override<T>(env: Environment, name: string, rule: z.ZodType<T>): T | undefined {
  const value = env[name];
  if (value === undefined) return undefined;
  const parsed = rule.safeParse(value);
  if (parsed.success) return parsed.data;
  // Stryker disable next-line StringLiteral: a model id or a turn limit breaks one rule at a time, so no two messages are joined
  const broken = parsed.error.issues.map((i) => i.message).join("; ");
  throw new Error(`invalid ${name} '${value}': ${broken}`);
}

export const cloudSettings = (task: string, file = SETTINGS_FILE): ClaudeSettings =>
  settingsFor(task, "cloud", file);

export function localSettings(
  task: string,
  env: Environment,
  file = SETTINGS_FILE,
): ClaudeSettings {
  const settings = settingsFor(task, "local", file);
  const prefix = `SANDCASTLE_${task.toUpperCase()}`;
  const turns = TURN_LIMIT_OVERRIDES.includes(task)
    ? override(env, `${prefix}_MAX_TURNS`, z.coerce.number().pipe(maxTurns))
    : undefined;
  return {
    ...settings,
    model: override(env, `${prefix}_MODEL`, model) ?? settings.model,
    maxTurns: turns ?? settings.maxTurns,
  };
}
