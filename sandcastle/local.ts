#!/usr/bin/env node

import { run } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readRetroRequest, runRetro } from "./interface.ts";
import type { RetroAgentAnswer, RetroAgentRequest } from "./interface.ts";
import { localAgent } from "./local-agent.ts";
import { hubSkills } from "./sandbox-provisioning.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(process.env.SANDCASTLE_TARGET_REPO ?? process.cwd());
const CONFIG_DIR = resolve(process.env.SANDCASTLE_CONFIG_DIR ?? join(REPO_ROOT, ".sandcastle"));
const PROMPT_FILE = resolve(
  process.env.SANDCASTLE_PROMPT ?? join(HERE, "..", "prompts", "python", "retro.prompt.md"),
);
const LOGS_DIR = join(CONFIG_DIR, "logs");
const STAGE = join(".factory", "retro");
const USAGE = "Usage: retro <pr-number> [--repo owner/name] [--post | --dry-run]";

async function claude(request: RetroAgentRequest): Promise<RetroAgentAnswer> {
  const { credential, jsonSchema, branch, onOutputLine } = request;
  console.error(`[retro] ${branch} — sandcastle Seatbelt sandbox, model ${request.model}…`);
  const skills = hubSkills(HERE);
  const env: Record<string, string> =
    credential.kind === "api-key"
      ? { ANTHROPIC_API_KEY: credential.key }
      : { CLAUDE_CODE_OAUTH_TOKEN: credential.token };
  const { stdout, iterations } = await run({
    agent: localAgent(request, [...skills.args, "--json-schema", jsonSchema]),
    sandbox: seatbelt({ env, mounts: [skills.mount] }),
    cwd: REPO_ROOT,
    branchStrategy: { type: "branch", branch },
    copyToWorktree: [STAGE],
    promptFile: PROMPT_FILE,
    maxIterations: 1,
    logging: {
      type: "file",
      path: join(LOGS_DIR, `${branch.replaceAll("/", "-")}.log`),
      onAgentStreamEvent(event) {
        if (event.type === "raw") onOutputLine(event.line);
      },
    },
  });
  return { output: stdout, sessionFile: iterations.at(-1)?.sessionFilePath ?? null };
}

const [task, ...args] = process.argv.slice(2);
if (task !== "retro") {
  console.error(`Usage: local.ts retro [args]\nunknown task: ${task ?? "none given"}`);
  process.exit(2);
}

const request = readRetroRequest(args);
if (request.kind === "refused") {
  console.error(`[retro] ${request.reason}\n${USAGE}`);
  process.exit(2);
}

const retro = await runRetro(request, {
  github: fetch,
  claude,
  print: console.log,
  checkout: REPO_ROOT,
  home: homedir(),
  settingsFile: join(CONFIG_DIR, ".env"),
  stagedFilesFolder: join(REPO_ROOT, STAGE),
  localRunsFolder: LOGS_DIR,
});

switch (retro.kind) {
  case "printed":
    console.error("[retro] dry run — filed nothing. Re-run with --post to file the retro ticket.");
    break;
  case "filed":
    console.error(`[retro] filed ${retro.ticket.url}`);
    for (const { url } of retro.subIssues) console.error(`  - ${url}`);
    for (const { url } of retro.recurred) console.error(`  - ${url} (seen before: commented)`);
    break;
  case "refused":
  case "failed":
    console.error(`[retro] ${retro.kind}: ${retro.reason}`);
    process.exitCode = retro.kind === "refused" ? 2 : 1;
}
