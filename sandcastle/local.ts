#!/usr/bin/env node

import { run } from "@ai-hero/sandcastle";
import type { SandboxHooks } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import type { SeatbeltOptions } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  readExploreRequest,
  readImplementRequest,
  readRetroRequest,
  runExplore,
  runImplement,
  runRetro,
} from "./interface.ts";
import type {
  ExploreAgentAnswer,
  ExploreAgentRequest,
  ImplementAgentAnswer,
  ImplementAgentRequest,
  RetroAgentAnswer,
  RetroAgentRequest,
} from "./interface.ts";
import { localAgent } from "./local-agent.ts";
import { SETUP_COMMAND, hubSkills, provisionSandbox } from "./sandbox-provisioning.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const HUB = dirname(HERE);
const REPO_ROOT = resolve(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd());
const CONFIG_DIR = resolve(process.env.SANDCASTLE_CONFIG_DIR ?? join(REPO_ROOT, ".sandcastle"));
const LOGS_DIR = join(CONFIG_DIR, "logs");
const RETRO_STAGE = join(".factory", "retro");

const USAGES = {
  explore: "Usage: explore <issue-number> [--repo owner/name] [--post | --dry-run]",
  implement: "Usage: implement <issue-number> [--repo owner/name] [--post | --dry-run]",
  retro: "Usage: retro <pr-number> [--repo owner/name] [--post | --dry-run]",
};

type Task = keyof typeof USAGES;
type AgentRequest = ExploreAgentRequest | ImplementAgentRequest | RetroAgentRequest;
type AgentAnswer = ExploreAgentAnswer & ImplementAgentAnswer & RetroAgentAnswer;
type Toolchain = Pick<SeatbeltOptions, "env" | "mounts"> & { hooks?: SandboxHooks };

const COMMITTER = {
  GIT_AUTHOR_NAME: "software-factory",
  GIT_AUTHOR_EMAIL: "software-factory@users.noreply.github.com",
  GIT_COMMITTER_NAME: "software-factory",
  GIT_COMMITTER_EMAIL: "software-factory@users.noreply.github.com",
};

const readOnly = (): Toolchain => ({});

function committingThroughTheBrakes(): Toolchain {
  const { env, mounts, hubCommit } = provisionSandbox(REPO_ROOT, HERE);
  console.error(`[implement] hub hooks ${hubCommit.slice(0, 12)}`);
  return {
    env: { ...COMMITTER, ...env },
    mounts,
    hooks: { sandbox: { onSandboxReady: [{ command: SETUP_COMMAND, timeoutMs: 900_000 }] } },
  };
}

const agentFor =
  (task: Task, stagedFiles: string[], prepare: () => Toolchain = readOnly) =>
  async (request: AgentRequest): Promise<AgentAnswer> => {
    const { credential, branch, onOutputLine } = request;
    const schema = "jsonSchema" in request ? ["--json-schema", request.jsonSchema] : [];
    const skills = hubSkills(HERE);
    const { mounts: sandboxMounts } =
      "sandbox" in request ? request.sandbox : { mounts: [skills.mount] };
    const { env: toolchainEnv = {}, mounts = [], hooks } = prepare();
    console.error(`[${task}] ${branch} — sandcastle Seatbelt sandbox, model ${request.model}…`);
    const env: Record<string, string> =
      credential.kind === "api-key"
        ? { ANTHROPIC_API_KEY: credential.key }
        : { CLAUDE_CODE_OAUTH_TOKEN: credential.token };
    const { stdout, iterations, preservedWorktreePath } = await run({
      agent: localAgent(request, [...skills.args, ...schema]),
      sandbox: seatbelt({
        env: { ...env, ...toolchainEnv },
        mounts: [...mounts, ...sandboxMounts],
      }),
      cwd: REPO_ROOT,
      branchStrategy: { type: "branch", branch },
      copyToWorktree: stagedFiles,
      ...(hooks && { hooks }),
      promptFile: resolve(
        process.env.SANDCASTLE_PROMPT ?? join(HERE, "..", "prompts", "python", `${task}.prompt.md`),
      ),
      maxIterations: 1,
      logging: {
        type: "file",
        path: join(LOGS_DIR, `${branch.replaceAll("/", "-")}.log`),
        onAgentStreamEvent(event) {
          if (event.type === "raw") onOutputLine(event.line);
        },
      },
    });
    return {
      output: stdout,
      sessionFile: iterations.at(-1)?.sessionFilePath ?? null,
      uncommittedWorktree: preservedWorktreePath ?? null,
    };
  };

const SHARED = {
  github: fetch,
  print: console.log,
  checkout: REPO_ROOT,
  home: homedir(),
  settingsFile: join(CONFIG_DIR, ".env"),
  localRunsFolder: LOGS_DIR,
};

function refuseArguments(task: Task, reason: string): never {
  console.error(`[${task}] ${reason}\n${USAGES[task]}`);
  process.exit(2);
}

function reportStop(task: Task, result: "refused" | "failed", reason: string): void {
  console.error(`[${task}] ${result}: ${reason}`);
  process.exitCode = result === "refused" ? 2 : 1;
}

async function explore(args: string[]): Promise<void> {
  const request = readExploreRequest(args);
  if (request.kind === "refused") return refuseArguments("explore", request.reason);
  const staged = ["ticket.md", "tickets.md"].map((name) => join(".factory", name));
  const end = await runExplore(request, {
    ...SHARED,
    claude: agentFor("explore", staged),
    hubFolder: HUB,
    now: () => new Date(),
    stagedFilesFolder: join(REPO_ROOT, ".factory"),
  });
  if (end.result !== "explored") reportStop("explore", end.result, end.reason);
  else if (request.kind === "post") {
    console.error(
      `[explore] posted comment + labels to #${request.ticket} (verdict:${end.verdict}).`,
    );
  } else console.error("[explore] dry run — nothing posted. Re-run with --post to comment.");
}

async function implement(args: string[]): Promise<void> {
  const request = readImplementRequest(args);
  if (request.kind === "refused") return refuseArguments("implement", request.reason);
  const staged = [join(".factory", "ticket.md")];
  const end = await runImplement(request, {
    ...SHARED,
    claude: agentFor("implement", staged, committingThroughTheBrakes),
  });
  switch (end.result) {
    case "committed":
      console.error(
        `[implement] dry run — pushed nothing and opened no PR. The commits are on the local branch ${end.branch}. Re-run with --post to publish.`,
      );
      break;
    case "pr-opened":
      console.error(
        `[implement] opened or reused the draft PR ${end.url}, and handed it to review.`,
      );
      break;
    case "refused":
    case "failed":
      reportStop("implement", end.result, end.reason);
  }
}

async function retro(args: string[]): Promise<void> {
  const request = readRetroRequest(args);
  if (request.kind === "refused") return refuseArguments("retro", request.reason);
  const end = await runRetro(request, {
    ...SHARED,
    claude: agentFor("retro", [RETRO_STAGE]),
    stagedFilesFolder: join(REPO_ROOT, RETRO_STAGE),
  });
  switch (end.kind) {
    case "printed":
      console.error(
        "[retro] dry run — filed nothing. Re-run with --post to file the retro ticket.",
      );
      break;
    case "filed":
      console.error(`[retro] filed ${end.ticket.url}`);
      for (const { url } of end.subIssues) console.error(`  - ${url}`);
      for (const { url } of end.recurred) console.error(`  - ${url} (seen before: commented)`);
      break;
    case "refused":
    case "failed":
      reportStop("retro", end.kind, end.reason);
  }
}

const TASKS = new Map([
  ["explore", explore],
  ["implement", implement],
  ["retro", retro],
]);

const [task = "", ...args] = process.argv.slice(2);
const runTask = TASKS.get(task);
if (!runTask) {
  console.error(
    `Usage: local.ts <${[...TASKS.keys()].join("|")}> [args]\nunknown task: ${task || "none given"}`,
  );
  process.exit(2);
}
await runTask(args);
