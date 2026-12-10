#!/usr/bin/env node
// Hub-owned local-factory ENTRYPOINT — onboarding + dispatch (home-repo #36; ADR-0010).
//
// ADR-0010 pushes the ADR-0009 seed to its limit: a child repo carries only a ~30-line bash
// SEED (`.sandcastle/start.sh`) that does the irreducible preflight (macOS, git, Node — you
// cannot check "is Node installed?" from inside Node), pulls this engine into the per-ref cache
// (`~/.factory/sandcastle/<ref>/`) at the moving tag `@v0`, and `exec`s THIS file. Everything
// that can evolve lives here and is inherited by every child at the pin — no copied files to
// drift. `sandcastle.mjs` is dissolved: its pull logic folded into the bash seed, its
// delegation into this entrypoint.
//
// This entrypoint is the single door the seed knows about. It:
//   1. ONBOARDS the developer — the one-time, interactive setup the old fat `start.sh` did:
//        · `gh` present + authenticated (the runner reads and labels issues via `gh`);
//        · a sandbox credential in `.sandcastle/.env` (the Seatbelt sandbox gets a fresh $HOME
//          and can't read your Keychain, so your `claude` login can't cross in) — minted with
//          `claude setup-token` (CLAUDE_CODE_OAUTH_TOKEN, subscription) or an ANTHROPIC_API_KEY
//          fallback;
//        · prints how to feed the factory work (the labels).
//      Every step is idempotent — a no-op once satisfied, safe to re-run.
//   2. DISPATCHES the task to the engine by delegating to the pulled `bootstrap.mjs` (which runs
//      `npm ci` once per lockfile, then maps the task to its runner). `--setup` stops after
//      onboarding without running.
//
// Usage (invoked by the seed, not by hand). The seed passes everything through:
//   node onboard.mjs                 # onboard, then `poll`           (the default — "start the factory")
//   node onboard.mjs --once          # onboard, then `poll --once`    (flags pass through to poll)
//   node onboard.mjs --setup         # onboard only; don't run
//   node onboard.mjs explore <n> …   # onboard, then `explore <n>`    (dry run unless --post)
//   node onboard.mjs implement <n> … # onboard, then `implement <n>`  (dry run unless --post)
//   node onboard.mjs review <pr> …   # onboard, then `review <pr>`    (dry run unless --post)
//   node onboard.mjs poll …          # onboard, then `poll` with the given flags
//
// Target & config come from the seed via the environment (so the engine is repo-agnostic):
//   SANDCASTLE_TARGET_REPO  the child repo to act on (git root)
//   SANDCASTLE_CONFIG_DIR   the child's .sandcastle/ — holds the per-dev .env

import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url)); // the engine dir inside the per-ref cache
const CONFIG_DIR = resolve(
  process.env.SANDCASTLE_CONFIG_DIR ??
    join(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd(), ".sandcastle"),
);
const ENV_FILE = join(CONFIG_DIR, ".env");

// Known tasks (mirror bootstrap.mjs). A leading positional naming one selects it; otherwise the
// default is `poll` — "start the factory" — with the remaining flags passed straight through.
const TASKS = new Set(["explore", "implement", "review", "poll"]);

// --- tiny stderr UI (plain if not a TTY). Onboarding chatter goes to STDERR so it never mixes
//     with the task's stdout (run-explore prints the VERDICT to stdout). -----------------------
const tty = process.stderr.isTTY;
const c = (code, s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
const B = (s) => c("1", s), G = (s) => c("32", s), Y = (s) => c("33", s), C = (s) => c("36", s);
const step = (s) => process.stderr.write(`\n${C("==>")} ${B(s)}\n`);
const ok = (s) => process.stderr.write(`  ${G("✓")} ${s}\n`);
const warn = (s) => process.stderr.write(`  ${Y("!")} ${s}\n`);
const say = (s) => process.stderr.write(`${s}\n`);
function die(msg, code = 1) {
  process.stderr.write(`\n${c("31", "error:")} ${msg}\n`);
  process.exit(code);
}

// --- arg handling: pull out --setup / -h, decide the task, keep the rest for the runner -------
function parse(argv) {
  const rest = [];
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
  // First remaining positional that names a task selects it; else default to poll.
  let task = "poll";
  if (rest.length && TASKS.has(rest[0])) task = rest.shift();
  return { setupOnly, task, taskArgs: rest };
}

// --- a tool must be present; offer a Homebrew install, else print the manual step. Never silent.
function ensureTool(cmd, formula, hint) {
  try {
    execFileSync(cmd, ["--version"], { stdio: "ignore" });
    return;
  } catch {
    /* missing — handled below */
  }
  let brew = false;
  try {
    execFileSync("brew", ["--version"], { stdio: "ignore" });
    brew = true;
  } catch {
    /* no brew */
  }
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

// --- line-buffered prompts over the controlling TTY (/dev/tty), so they work even when stdin is
//     piped. Hidden read for the token: no echo, so it is never shown or scrolled back. --------
function readFromTty(hidden) {
  // `read` from the shell handles the TTY, raw mode, and (with -s) echo suppression portably.
  const flags = hidden ? "-rs" : "-r";
  const out = execFileSync("bash", ["-c", `IFS= read ${flags} REPLY </dev/tty; printf %s "$REPLY"`], {
    stdio: ["inherit", "pipe", "inherit"],
    encoding: "utf8",
  });
  if (hidden) process.stderr.write("\n"); // -s swallows the trailing newline
  return out;
}
function askYesNo(prompt) {
  process.stderr.write(`  ${Y("!")} ${prompt}`);
  return /^y/i.test(readFromTty(false).trim());
}
function askHidden(prompt) {
  process.stderr.write(prompt);
  return readFromTty(true);
}

// --- onboarding steps ------------------------------------------------------------------------
function haveCredential() {
  return Boolean(process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.ANTHROPIC_API_KEY);
}

function onboardCredential() {
  step("Sandbox credential");
  // Load the per-dev .env (if any) so an already-saved token counts. Node >= 20.12 (the seed's
  // floor) ships process.loadEnvFile.
  try {
    process.loadEnvFile(ENV_FILE);
  } catch {
    /* no .env yet — fall back to the ambient environment */
  }
  if (haveCredential()) {
    ok("A sandbox credential is already set (shell env or .sandcastle/.env).");
    return;
  }
  warn("No sandbox credential yet. The Seatbelt sandbox needs its own token (your Keychain can't cross in).");
  let claude = false;
  try {
    execFileSync("claude", ["--version"], { stdio: "ignore" });
    claude = true;
  } catch {
    /* claude CLI not installed */
  }
  if (claude) {
    say("  Minting a subscription token now — follow the browser prompt, then copy the token it prints.");
    say(`  (Prefer an API key? Press Ctrl-C, put ANTHROPIC_API_KEY in ${C(".sandcastle/.env")}, and re-run.)`);
    try {
      execFileSync("claude", ["setup-token"], { stdio: "inherit" });
    } catch {
      warn("claude setup-token did not finish cleanly — paste the token below if you have it.");
    }
  } else {
    warn("The 'claude' CLI isn't installed, so I can't mint a token for you.");
    say('  Get one with "claude setup-token" on a machine that has it, or use an Anthropic API key.');
  }
  const token = askHidden("  Paste the token (input hidden), or press Enter to abort: ").trim();
  if (!token) die("No token entered. Re-run when you have one.");
  // Write it gitignored + chmod 600, exactly as the old start.sh did. Never printed, never committed.
  writeFileSync(
    ENV_FILE,
    "# Sandbox credential — gitignored, per-dev. NEVER commit. Sourced by the runner.\n" +
      `CLAUDE_CODE_OAUTH_TOKEN=${token}\n`,
    { mode: 0o600 },
  );
  chmodSync(ENV_FILE, 0o600);
  process.env.CLAUDE_CODE_OAUTH_TOKEN = token; // so the dispatched runner sees it this run too
  ok("Saved to .sandcastle/.env (chmod 600). It will never be committed.");
}

function printLabelsHelp() {
  say(
    `\n${B("You're set up.")} To give the factory work:\n` +
      `  In a GitHub issue, apply  ${B("sf:local")}  +  ${B("agent:explore")}  (verdict comment) or\n` +
      `  ${B("sf:local")}  +  ${B("agent:implement")}  (draft PR, then auto-reviewed → ready for your merge).\n` +
      "  The poller picks it up, runs it in the sandbox, and posts back. It never merges.\n" +
      `  (${B("sf:local")} also makes the cloud runner skip it — no double runs.)\n`,
  );
}

// --- main ------------------------------------------------------------------------------------
const { setupOnly, task, taskArgs } = parse(process.argv.slice(2));

say(`${B(C("Local software factory"))} — onboarding & launch`);

// 1. gh — present + authenticated (the irreducible git/node/macOS preflight is the bash seed's).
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

// 2. credential.
onboardCredential();

// 3. how to feed it work.
printLabelsHelp();

if (setupOnly) {
  step("Setup complete");
  say(`  Start the factory any time with:  ${B("./.sandcastle/start.sh")}`);
  process.exit(0);
}

// 4. dispatch: hand off to the pulled bootstrap (npm ci once, then task -> runner). SANDCASTLE_*
//    is already in the environment (set by the seed) and inherited by the child.
const bootstrap = join(HERE, "bootstrap.mjs");
if (!existsSync(bootstrap)) {
  die(`the engine is missing bootstrap.mjs in ${HERE} — the cache is incomplete.`);
}
step(task === "poll" ? "Starting the poller — Ctrl-C to stop" : `Running ${task}`);
try {
  execFileSync("node", [bootstrap, task, ...taskArgs], { stdio: "inherit", env: process.env });
} catch (err) {
  process.exit(typeof err.status === "number" ? err.status : 1);
}
