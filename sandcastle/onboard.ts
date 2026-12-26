#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import {
  CREDENTIAL_LABELS,
  CREDENTIAL_VARS,
  type ClaudeCredential,
  credentialChoice,
  credentialInEnvFile,
  envFileWith,
  shadowedVars,
} from "./credential.ts";
import { exitStatusOf } from "./errors.ts";
import { nodeVersionProblem } from "./node-version.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const CONFIG_DIR = resolve(
  process.env.SANDCASTLE_CONFIG_DIR ??
    join(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd(), ".sandcastle"),
);
const ENV_FILE = join(CONFIG_DIR, ".env");

const TASKS = new Set(["explore", "implement", "review", "retro", "poll"]);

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
          "  ./.sandcastle/start.sh --setup    set up only (re-asks the Claude credential); don't start the poller\n" +
          "  ./.sandcastle/start.sh explore N  explore issue N (dry run; --post to comment)\n" +
          "  ./.sandcastle/start.sh implement N  implement issue N (dry run; --post to open a draft PR)\n" +
          "  ./.sandcastle/start.sh review N   review PR N (dry run; --post to comment + mark ready)\n" +
          "  ./.sandcastle/start.sh retro N    retro over PR N's cycle (dry run; files nothing)\n",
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

function useCredential(choice: ClaudeCredential, secret: string): void {
  process.env[CREDENTIAL_VARS[choice]] = secret;
  for (const name of shadowedVars(choice)) {
    if (!process.env[name]) continue;
    delete process.env[name];
    warn(`Ignoring ${name} from your shell so it can't shadow the ${CREDENTIAL_LABELS[choice]}.`);
  }
}

function askCredentialChoice(): ClaudeCredential {
  say("  Which Claude credential should the local agents use?");
  say(
    `    1) ${CREDENTIAL_LABELS["oauth-token"]} — claude setup-token, subscription billing (default)`,
  );
  say(`    2) ${CREDENTIAL_LABELS["api-key"]} — API billing`);
  for (;;) {
    process.stderr.write("  Choose [1/2]: ");
    const choice = credentialChoice(readFromTty(false));
    if (choice) return choice;
    warn("Answer 1 or 2 (Enter picks 1).");
  }
}

function mintSubscriptionToken(): string {
  let claude = false;
  try {
    execFileSync("claude", ["--version"], { stdio: "ignore" });
    claude = true;
  } catch {}
  if (claude) {
    say(
      "  Minting a subscription token now — follow the browser prompt, then copy the token it prints.",
    );
    try {
      execFileSync("claude", ["setup-token"], { stdio: "inherit" });
    } catch {
      warn("claude setup-token did not finish cleanly — paste the token below if you have it.");
    }
  } else {
    warn("The 'claude' CLI isn't installed, so I can't mint a token for you.");
    say('  Get one with "claude setup-token" on a machine that has it.');
  }
  return askHidden("  Paste the token (input hidden), or press Enter to abort: ").trim();
}

function onboardCredential(reask: boolean): void {
  step("Claude credential");
  const existing = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "";
  const fromShell = new Map(Object.values(CREDENTIAL_VARS).map((v) => [v, process.env[v]]));
  try {
    process.loadEnvFile(ENV_FILE);
  } catch {}
  for (const [name, value] of fromShell) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  const stored = credentialInEnvFile(existing);
  if (stored && !reask) {
    useCredential(stored, parseEnv(existing)[CREDENTIAL_VARS[stored]] ?? "");
    ok(
      `Using the ${CREDENTIAL_LABELS[stored]} in .sandcastle/.env (re-run with --setup to change it).`,
    );
    return;
  }
  if (!stored && !reask && Object.values(CREDENTIAL_VARS).some((v) => process.env[v])) {
    ok("A Claude credential is set in your shell env.");
    return;
  }
  warn("The Seatbelt sandbox needs its own Claude credential (your Keychain can't cross in).");
  const choice = askCredentialChoice();
  const secret =
    choice === "oauth-token"
      ? mintSubscriptionToken()
      : askHidden("  Paste the API key (input hidden), or press Enter to abort: ").trim();
  if (!secret) die(`No ${CREDENTIAL_LABELS[choice]} entered. Re-run when you have one.`);
  writeFileSync(ENV_FILE, envFileWith(existing, choice, secret), { mode: 0o600 });
  chmodSync(ENV_FILE, 0o600);
  useCredential(choice, secret);
  ok(
    `Saved the ${CREDENTIAL_LABELS[choice]} to .sandcastle/.env (chmod 600). It will never be committed.`,
  );
}

function printLabelsHelp(): void {
  say(
    `\n${B("You're set up.")} To give the factory work:\n` +
      `  In a GitHub issue, apply  ${B("sf:local")}  +  ${B("agent:explore")}  (verdict comment; an easy call goes on to implement) or\n` +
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

onboardCredential(setupOnly);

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
