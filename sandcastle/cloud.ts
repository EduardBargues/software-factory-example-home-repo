import { homedir } from "node:os";
import { join } from "node:path";
import { readRetroStep, runRetroStep } from "./interface.ts";

const [task, ...args] = process.argv.slice(2);
if (task !== "retro") {
  console.error(`usage: cloud.ts retro <step> [args]\nunknown task: ${task ?? "none given"}`);
  process.exit(2);
}

const step = readRetroStep(args);
if (step.kind === "refused") {
  console.error(step.reason);
  process.exit(2);
}

const { result, outputs } = await runRetroStep(step, {
  github: fetch,
  print: console.error,
  checkout: process.cwd(),
  home: homedir(),
  stagedFilesFolder: join(".factory", "retro"),
  localRunsFolder: join(".sandcastle", "logs"),
});
for (const [name, value] of Object.entries(outputs)) process.stdout.write(`${name}=${value}\n`);
if (result === "failed") process.exitCode = 1;
