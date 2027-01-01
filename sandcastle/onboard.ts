#!/usr/bin/env node
import { execFileSync, spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { styleText } from "node:util";
import { readLocalCommand, setUpLocalFactory } from "./local-setup/interface.ts";
import type {
  LocalCommand,
  LocalTask,
  SetupMessage,
  SetupQuestion,
} from "./local-setup/interface.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const CONFIG_DIR = resolve(
  process.env.SANDCASTLE_CONFIG_DIR ??
    join(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd(), ".sandcastle"),
);
const EXIT_CODES = { failed: 1, refused: 2 };

const TASK_COMMANDS = {
  explore: ["local.ts", "explore"],
  implement: ["local.ts", "implement"],
  review: ["run-review.ts"],
  retro: ["local.ts", "retro"],
  poll: ["poll.ts"],
} as const satisfies Record<LocalTask, readonly [string, ...string[]]>;

const HOW_TO_GIVE_WORK = `
You're set up. To give the factory work:
  In a GitHub issue, apply  sf:local  +  agent:explore  (verdict comment; an easy call goes on to implement) or
  sf:local  +  agent:implement  (draft PR, then auto-reviewed → ready). To merge it, remove sf:local and
  agent:review, then add agent:review again: only a cloud review posts the check review / verdict that main requires.
  The poller picks it up, runs it in the sandbox, and posts back. It never merges.
  (sf:local also makes the cloud runner skip it: no double runs.)
`;

const styled = (style: "bold" | "green" | "yellow" | "red", text: string): string =>
  styleText(style, text, { stream: process.stderr });

const PREFIXES: Record<SetupMessage["kind"], string> = {
  step: `\n${styled("bold", "==>")} `,
  done: `  ${styled("green", "✓")} `,
  warning: `  ${styled("yellow", "!")} `,
  info: "  ",
};

const print = ({ kind, text }: SetupMessage): void => console.error(PREFIXES[kind] + text);

async function ask({ text, isAnswerSecret }: SetupQuestion): Promise<string> {
  process.stderr.write(`  ${text}`);
  const read = `IFS= read ${isAnswerSecret ? "-rs" : "-r"} REPLY </dev/tty || exit 1; printf %s "$REPLY"`;
  const answer = execFileSync("bash", ["-c", read], {
    stdio: ["inherit", "pipe", "inherit"],
    encoding: "utf8",
  });
  if (isAnswerSecret) console.error();
  return answer;
}

async function start(command: LocalCommand): Promise<number> {
  const setup = await setUpLocalFactory(command, {
    nodeVersion: process.version,
    environment: process.env,
    engineFolder: HERE,
    settingsFile: join(CONFIG_DIR, ".env"),
    print,
    ask,
  });
  if (setup.result !== "ready") {
    console.error(`\n${styled("red", "error:")} ${setup.reason}`);
    return EXIT_CODES[setup.result];
  }
  console.error(HOW_TO_GIVE_WORK);
  if (command.kind === "set-up-only") {
    console.error("Setup complete. Start the factory any time with: ./.sandcastle/start.sh");
    return 0;
  }
  const isPolling = command.task === "poll";
  const text = isPolling ? "Starting the poller. Ctrl-C to stop" : `Running ${command.task}`;
  print({ kind: "step", text });
  const [file, ...taskName] = TASK_COMMANDS[command.task];
  const taskCommand = [join(HERE, file), ...taskName, ...command.taskArguments];
  const options = { stdio: "inherit", env: setup.taskEnvironment } as const;
  return spawnSync(process.execPath, taskCommand, options).status ?? 1;
}

const request = readLocalCommand(process.argv.slice(2));
if (request.kind === "help") console.error(request.usage);
else if (request.kind === "refused") {
  console.error(`${styled("red", "error:")} ${request.reason}. --help shows what you can run`);
  process.exitCode = EXIT_CODES.refused;
} else process.exitCode = await start(request);
