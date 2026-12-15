#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { exitStatusOf } from "./errors.ts";
import { nodeVersionProblem } from "./node-version.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const CONFIG_DIR = resolve(
  process.env.SANDCASTLE_CONFIG_DIR ??
    join(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd(), ".sandcastle"),
);
const ENV_FILE = join(CONFIG_DIR, ".env");

const TASKS = new Set(["explore", "implement", "review", "poll"]);

const tty = process.stderr.isTTY;
const c = (code: string, s: string): string => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const B = (s: string): string => c("1", s);
const G = (s: string): string => c("32", s);
const Y = (s: string): string => c("33", s);
const C = (s: string): string => c("36", s);
const step = (s: string): boolean => process.stderr.write(`\n${C("==>")} ${B(s)}\n`);
const ok = (s: string): boolean => process.stderr.write(`  ${G("✓")} ${s}\n`);
const warn = (s: string): boolean => process.stderr.write(`  ${Y("!")} ${s}\n`);
const say = (s: string): boolean => process.stderr.write(`${s}\n`);
function die(msg: string, code = 1): never {
  process.stderr.write(`\n${c("31", "error:")} ${msg}\n`);
  process.exit(code);
}

function parse(argv: string[]): { setupOnly: boolean; task: string; taskArgs: string[] } {
  const rest: string[] = [];
  let setupOnly = false;
  for (const a of argv) {
    if (a === "--setup" || a === "--setup-only") setupOnly = true;
    else if (a === "-h" || a === "--help") {
      say(
        "Local software factory — onboard & run.\n\n" +
          "  ./.sandcastle/start.sh            set up (idempotent) and start the poller (review > implement > explore)\n" +
          "  ./.sandcastle/start.sh --once     one tick (at most one unit of work) and exit\n" +
          "  ./.sandcastle/start.sh --dry-run --once   show what the poller WOULD run; runs nothing\n" +
          "  ./.sandcastle/start.sh --setup    set up only; don't start the poller\n" +
          "  ./.sandcastle/start.sh explore N  explore issue N (dry run; --post to comment)\n" +
          "  ./.sandcastle/start.sh implement N  implement issue N (dry run; --post to open a draft PR)\n" +
          "  ./.sandcastle/start.sh review N   review PR N (dry run; --post to comment + mark ready)\n",
      );
      process.exit(0);
    } else rest.push(a);
  }
  let task = "poll";
  const first = rest[0];
  if (first !== undefined && TASKS.has(first)) {
    task = first;
    rest.shift();
  }
  return { setupOnly, task, taskArgs: rest };
}

function ensureTool(cmd: string, formula: string, hint: string): void {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore" });
    return;
  } catch {}
  let brew = false;
  try {
    execFileSync("brew", ["--version"], { stdio: "ignore" });
    brew = true;
  } catch {}
  if (brew && askYesNo(`${cmd} is missing. Install it with Homebrew now? [y/N] `)) {
    try {
      execFileSync("brew", ["install", formula], { stdio: "inherit" });
      return;
    } catch {
      die(`brew install ${formula} failed — install ${cmd} manually: ${hint}`);
    }
  }
  die(`${cmd} is required. Install it and re-run: ${hint}`);
}

function readFromTty(hidden: boolean): string {
  const flags = hidden ? "-rs" : "-r";
  const out = execFileSync(
    "bash",
    ["-c", `IFS= read ${flags} REPLY </dev/tty; printf %s "$REPLY"`],
    {
      stdio: ["inherit", "pipe", "inherit"],
      encoding: "utf8",
    },
  );
  if (hidden) process.stderr.write("\n");
  return out;
}
function askYesNo(prompt: string): boolean {
  process.stderr.write(`  ${Y("!")} ${prompt}`);
  return /^y/i.test(readFromTty(false).trim());
}
function askHidden(prompt: string): string {
  process.stderr.write(prompt);
  return readFromTty(true);
}

function haveCredential(): boolean {
  return Boolean(process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.ANTHROPIC_API_KEY);
}

function onboardCredential(): void {
  step("Sandbox credential");
  try {
    process.loadEnvFile(ENV_FILE);
  } catch {}
  if (haveCredential()) {
    ok("A sandbox credential is already set (shell env or .sandcastle/.env).");
    return;
  }
  warn(
    "No sandbox credential yet. The Seatbelt sandbox needs its own token (your Keychain can't cross in).",
  );
  let claude = false;
  try {
    execFileSync("claude", ["--version"], { stdio: "ignore" });
    claude = true;
  } catch {}
  if (claude) {
    say(
      "  Minting a subscription token now — follow the browser prompt, then copy the token it prints.",
    );
    say(
      `  (Prefer an API key? Press Ctrl-C, put ANTHROPIC_API_KEY in ${C(".sandcastle/.env")}, and re-run.)`,
    );
    try {
      execFileSync("claude", ["setup-token"], { stdio: "inherit" });
    } catch {
      warn("claude setup-token did not finish cleanly — paste the token below if you have it.");
    }
  } else {
    warn("The 'claude' CLI isn't installed, so I can't mint a token for you.");
    say(
      '  Get one with "claude setup-token" on a machine that has it, or use an Anthropic API key.',
    );
  }
  const token = askHidden("  Paste the token (input hidden), or press Enter to abort: ").trim();
  if (!token) die("No token entered. Re-run when you have one.");
  writeFileSync(
    ENV_FILE,
    "# Sandbox credential — gitignored, per-dev. NEVER commit. Sourced by the runner.\n" +
      `CLAUDE_CODE_OAUTH_TOKEN=${token}\n`,
    { mode: 0o600 },
  );
  chmodSync(ENV_FILE, 0o600);
  process.env.CLAUDE_CODE_OAUTH_TOKEN = token;
  ok("Saved to .sandcastle/.env (chmod 600). It will never be committed.");
}

function printLabelsHelp(): void {
  say(
    `\n${B("You're set up.")} To give the factory work:\n` +
      `  In a GitHub issue, apply  ${B("sf:local")}  +  ${B("agent:explore")}  (verdict comment) or\n` +
      `  ${B("sf:local")}  +  ${B("agent:implement")}  (draft PR, then auto-reviewed → ready for your merge).\n` +
      "  The poller picks it up, runs it in the sandbox, and posts back. It never merges.\n" +
      `  (${B("sf:local")} also makes the cloud runner skip it — no double runs.)\n`,
  );
}

const nodeProblem = nodeVersionProblem(process.version);
if (nodeProblem) die(nodeProblem);

const { setupOnly, task, taskArgs } = parse(process.argv.slice(2));

say(`${B(C("Local software factory"))} — onboarding & launch`);

step("GitHub CLI");
ensureTool("gh", "gh", "https://cli.github.com or: brew install gh");
try {
  execFileSync("gh", ["auth", "status"], { stdio: "ignore" });
  ok("gh is authenticated");
} catch {
  warn("gh is not logged in — the runner reads and labels issues via gh.");
  try {
    execFileSync("gh", ["auth", "login"], { stdio: "inherit" });
  } catch {
    die("gh login did not complete. Run 'gh auth login' and re-run.");
  }
  ok("gh is authenticated");
}

onboardCredential();

printLabelsHelp();

if (setupOnly) {
  step("Setup complete");
  say(`  Start the factory any time with:  ${B("./.sandcastle/start.sh")}`);
  process.exit(0);
}

const bootstrap = join(HERE, "bootstrap.ts");
if (!existsSync(bootstrap)) {
  die(`the engine is missing bootstrap.ts in ${HERE} — the cache is incomplete.`);
}
step(task === "poll" ? "Starting the poller — Ctrl-C to stop" : `Running ${task}`);
try {
  execFileSync("node", [bootstrap, task, ...taskArgs], { stdio: "inherit", env: process.env });
} catch (err) {
  process.exit(exitStatusOf(err));
}
