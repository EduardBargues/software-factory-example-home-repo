import { z } from "zod";
import { messageOf } from "./errors.ts";

export const OWNER_REPO = String.raw`[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+`;

const REPO_PATH = /^(?!\/)(?!~)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9_.\-/]+(?::\d+(?:-\d+)?)?$/;

const ONE_LINE = "One plain line: no markdown headings, no HTML, no absolute or ~ paths.";

export const text = (max: number, description: string) =>
  z
    .string()
    .max(max)
    .regex(/\S/, "required non-empty string")
    .describe(`${description} ${ONE_LINE}`);

export const repoPath = z
  .string()
  .regex(REPO_PATH, "must be repo-relative like src/x.py or src/x.py:10-20");

export type Parsed = { data: unknown; error?: undefined } | { data?: undefined; error: string };

export function parseJson(output: string): Parsed {
  try {
    return { data: JSON.parse(output) };
  } catch (error) {
    return { error: `the agent output is not valid JSON (${messageOf(error)})` };
  }
}

const placeOf = (path: readonly PropertyKey[]): string =>
  path
    .map((key, index) =>
      typeof key === "number" ? `[${key}]` : `${index ? "." : ""}${String(key)}`,
    )
    .join("") || "(report)";

export const zodErrors = ({ issues }: z.ZodError): string[] =>
  issues.map(({ path, message }) => `${placeOf(path)}: ${message}`);
