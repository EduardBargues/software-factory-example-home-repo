import { homedir } from "node:os";
import { join } from "node:path";
import {
  readExploreStep,
  readImplementStep,
  readRetroStep,
  runExploreStep,
  runImplementStep,
  runRetroStep,
} from "./interface.ts";

type StepEnd = { result: "done" | "failed"; outputs: Record<string, string | boolean> };

const SHARED = {
  github: fetch,
  print: console.error,
  checkout: process.cwd(),
  home: homedir(),
};

function refuse(reason: string): never {
  console.error(reason);
  process.exit(2);
}

async function explore(args: string[]): Promise<StepEnd> {
  const step = readExploreStep(args);
  if (step.kind === "refused") return refuse(step.reason);
  return runExploreStep(step, {
    ...SHARED,
    now: () => new Date(),
    stagedFilesFolder: ".factory",
  });
}

async function implement(args: string[]): Promise<StepEnd> {
  const step = readImplementStep(args);
  if (step.kind === "refused") return refuse(step.reason);
  return runImplementStep(step, SHARED);
}

function runUrlOf({ GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID }: NodeJS.ProcessEnv) {
  return GITHUB_SERVER_URL && GITHUB_REPOSITORY && GITHUB_RUN_ID
    ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
    : "";
}

async function retro(args: string[]): Promise<StepEnd> {
  const step = readRetroStep(args);
  if (step.kind === "refused") return refuse(step.reason);
  return runRetroStep(step, {
    ...SHARED,
    stagedFilesFolder: join(".factory", "retro"),
    localRunsFolder: join(".sandcastle", "logs"),
    runUrl: runUrlOf(process.env),
  });
}

const TASKS = new Map([
  ["explore", explore],
  ["implement", implement],
  ["retro", retro],
]);

const [task = "", ...args] = process.argv.slice(2);
const run =
  TASKS.get(task) ??
  refuse(
    `usage: cloud.ts <${[...TASKS.keys()].join("|")}> <step> [args]\nunknown task: ${task || "none given"}`,
  );
const { result, outputs } = await run(args);
for (const [name, value] of Object.entries(outputs)) process.stdout.write(`${name}=${value}\n`);
if (result === "failed") process.exitCode = 1;
