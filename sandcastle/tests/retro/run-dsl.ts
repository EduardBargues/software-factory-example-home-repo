import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runRetro } from "../../interface.ts";
import type {
  AcceptedRetroRequest,
  RetroAgentAnswer,
  RetroAgentRequest,
  RetroProposal,
  RetroRun,
} from "../../interface.ts";
import type { FakeGithub } from "../fakes/github.ts";
import { filesIn, newStagedCycle, prepare } from "./staging-dsl.ts";
import type { Cycle } from "./staging-dsl.ts";

export { retroTicketOf } from "./staging-dsl.ts";

export const DRY_RUN = { kind: "dry-run", pr: 9, repo: "acme/shop" } as const;
export const POST = { ...DRY_RUN, kind: "post" } as const;

export const LINT: RetroProposal = {
  title: "Lint bans bare except",
  layer: "automated-check",
  repo: "acme/shop",
  problem: "Review fixed a bare except.",
  evidence: [{ cites: "review run 1", happened: "fixed a bare except" }],
  change: "Enable ruff rule E722.",
  paths: ["pyproject.toml"],
  impact: { level: "medium", reason: "one redone turn" },
  effort: { size: "S", reason: "one line" },
  aspects: ["quality"],
  worth_a_ticket: true,
};

export const reporting = (summary: string, ...proposals: RetroProposal[]): string =>
  JSON.stringify({ summary, proposals });

export const SESSION = `${JSON.stringify({
  type: "assistant",
  message: { id: "m1", usage: { input_tokens: 5, output_tokens: 7 } },
})}\n`;

type Setup = {
  request?: AcceptedRetroRequest;
  shell?: Record<string, string>;
  settingsFile?: string;
  isGithubTokenInFile?: boolean;
  isSettingsFileUnreadable?: boolean;
  isClone?: boolean;
  change?: (cycle: Cycle) => void;
  githubFails?: (github: FakeGithub) => void;
  session?: string;
  agentAnswers?: (session: string, say: (line: string) => void) => RetroAgentAnswer;
};

type Asked = Omit<RetroAgentRequest, "onOutputLine">;

type Ran = {
  root: string;
  run: RetroRun;
  github: FakeGithub;
  requests: number;
  asked: Asked[];
  staged: Record<string, string> | undefined;
  printed: string[];
  logged: string[];
  summary: Record<string, unknown> | undefined;
  transcript: string | undefined;
};

const LOCAL_SETTINGS = [
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "SANDCASTLE_RETRO_MODEL",
  "SANDCASTLE_RETRO_MAX_TURNS",
];

export const TOKEN_IN_SHELL = { CLAUDE_CODE_OAUTH_TOKEN: "shell-token" };

export async function retro(
  t: TestContext,
  {
    request = DRY_RUN,
    shell = TOKEN_IN_SHELL,
    settingsFile,
    isGithubTokenInFile = false,
    isSettingsFileUnreadable = false,
    isClone = false,
    change = () => {},
    githubFails = () => {},
    session = SESSION,
    agentAnswers = (sessionFile) => ({ output: reporting("One catch.", LINT), sessionFile }),
  }: Setup = {},
): Promise<Ran> {
  const cycle = newStagedCycle();
  change(cycle);
  const { github, root, stagedFilesFolder, localRunsFolder } = prepare(t, cycle, [
    "GET issues",
    "POST issues",
    "PATCH issue",
    "POST issue/comments",
    "POST issue/sub_issues",
  ]);
  if (isClone) {
    const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args]);
    git("init", "-q");
    git("remote", "add", "origin", "https://github.com/acme/shop.git");
  }
  for (const name of LOCAL_SETTINGS) delete process.env[name];
  Object.assign(process.env, shell);
  mkdirSync(join(root, ".sandcastle"), { recursive: true });
  const settings = join(root, ".sandcastle", ".env");
  if (settingsFile !== undefined) writeFileSync(settings, settingsFile);
  if (isGithubTokenInFile) {
    writeFileSync(settings, `GH_TOKEN=${process.env.GH_TOKEN}\n`);
    process.env.GH_TOKEN = "";
  }
  if (isSettingsFileUnreadable) mkdirSync(settings);
  const sessionFile = join(root, "session.jsonl");
  writeFileSync(sessionFile, session);

  const asked: Asked[] = [];
  const printed: string[] = [];
  let staged: Ran["staged"];
  let requests = 0;
  const logged: string[] = [];
  t.mock.method(console, "error", (line: string) => logged.push(line));
  const run = await runRetro(request, {
    async github(input, init) {
      requests++;
      return github.fetch(input, init);
    },
    async claude({ onOutputLine, ...agentRequest }) {
      asked.push(agentRequest);
      staged = filesIn(stagedFilesFolder);
      const answer = agentAnswers(sessionFile, onOutputLine);
      githubFails(github);
      return answer;
    },
    print: (text) => printed.push(text),
    checkout: root,
    hubFolder: join(root, "hub"),
    home: "/srv/dev",
    settingsFile: settings,
    stagedFilesFolder,
    localRunsFolder,
  });
  const files = existsSync(localRunsFolder) ? readdirSync(localRunsFolder) : [];
  const read = (extension: string): string | undefined => {
    const found = files.filter(
      (name) => name.startsWith(`run-retro-${request.pr}-`) && name.endsWith(extension),
    );
    assert.ok(found.length <= 1, found.join());
    return found[0] && readFileSync(join(localRunsFolder, found[0]), "utf8");
  };
  const summary = read(".json");
  return {
    run,
    root,
    github,
    requests,
    asked,
    staged,
    printed,
    logged,
    summary: summary === undefined ? undefined : JSON.parse(summary),
    transcript: read(".jsonl"),
  };
}
