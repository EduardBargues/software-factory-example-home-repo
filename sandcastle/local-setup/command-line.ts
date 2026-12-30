const TASKS = ["explore", "implement", "review", "retro", "poll"] as const;

export type LocalTask = (typeof TASKS)[number];

export type LocalCommand =
  | { kind: "set-up-only" }
  | { kind: "run"; task: LocalTask; taskArguments: string[] };

export type LocalCommandRequest =
  | LocalCommand
  | { kind: "help"; usage: string }
  | { kind: "refused"; reason: string };

const USAGE = `Local software factory: set up and run.

  ./.sandcastle/start.sh              set up (idempotent) and start the poller (review > implement > explore)
  ./.sandcastle/start.sh --once       one tick (at most one unit of work) and exit
  ./.sandcastle/start.sh --dry-run --once   show what the poller WOULD run; runs nothing
  ./.sandcastle/start.sh --setup      set up only (re-asks the Claude credential); don't start the poller
  ./.sandcastle/start.sh explore N    explore issue N (dry run; --post to comment)
  ./.sandcastle/start.sh implement N  implement issue N (dry run; --post to open a draft PR)
  ./.sandcastle/start.sh review N     review PR N (dry run; --post to comment + mark ready)
  ./.sandcastle/start.sh retro N      retro over PR N's cycle (dry run; --post to file the retro ticket)`;

const HELP = new Set(["-h", "--help"]);
const SET_UP_ONLY = new Set(["--setup", "--setup-only"]);

export function readLocalCommand(commandLine: readonly string[]): LocalCommandRequest {
  if (commandLine.some((argument) => HELP.has(argument))) return { kind: "help", usage: USAGE };

  const others = commandLine.filter((argument) => !SET_UP_ONLY.has(argument));
  if (others.length < commandLine.length) {
    if (others.length === 0) return { kind: "set-up-only" };
    return { kind: "refused", reason: `--setup runs nothing: leave out '${others.join(" ")}'` };
  }

  const [first] = commandLine;
  if (first === undefined || first.startsWith("-")) {
    return { kind: "run", task: "poll", taskArguments: [...commandLine] };
  }
  const task = TASKS.find((name) => name === first);
  if (task) return { kind: "run", task, taskArguments: commandLine.slice(1) };
  return { kind: "refused", reason: `unknown task '${first}': name one of ${TASKS.join(", ")}` };
}
