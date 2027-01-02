import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runExplore } from "../../interface.ts";
import type {
  AcceptedExploreRequest,
  ExploreAgentAnswer,
  ExploreAgentRequest,
  ExploreReport,
  ExploreRun,
} from "../../interface.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeGithub, FakeIssue } from "../fakes/github.ts";

export const TICKET = { repo: "acme/shop", number: 12 };
export const DRY_RUN = { kind: "dry-run", ticket: 12, repo: "acme/shop" } as const;
export const POST = { ...DRY_RUN, kind: "post" } as const;
export const TOKEN_IN_SHELL = { CLAUDE_CODE_OAUTH_TOKEN: "shell-token" };
export const HOME = "/srv/dev";
export const NOW = "2026-12-23T00:00:00Z";

export const EASY_CALL: ExploreReport = {
  request: "Poll each configured repo once.",
  where: [{ path: "src/app/poll.py:14-21", note: "the poll pass iterates the repo list" }],
  blast_radius: { level: "small", note: "one pure function" },
  door: { type: "two-way", note: "trivially revertible" },
  size: { prs: 1, note: "dedupe the list" },
  readiness: { ready: true, gaps: [] },
  risks: [],
  duplicates: [],
  built: [],
  verdict: { value: "easy-call", reason: "one small PR" },
};

export const reporting = (changes: Partial<ExploreReport> = {}): string =>
  JSON.stringify({ ...EASY_CALL, ...changes });

export const SESSION = `${JSON.stringify({
  type: "assistant",
  message: { id: "m1", usage: { input_tokens: 5, output_tokens: 7 } },
})}\n`;

const LOCAL_SETTINGS = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY", "SANDCASTLE_EXPLORE_MODEL"];

export type Workspace = {
  root: string;
  github: FakeGithub;
  ticket: FakeIssue;
  settingsFile: string;
  stagedFilesFolder: string;
  sessionFile: string;
};

export function newWorkspace(t: TestContext): Workspace {
  const root = mkdtempSync(join(tmpdir(), "explore-"));
  t.after(() => rmSync(root, { recursive: true }));
  const github = fakeGithub(t, [
    "GET issues",
    "GET issue",
    "GET issue/dependencies/blocked_by",
    "GET issue/parent",
    "POST issue/comments",
    "POST issue/labels",
    "DELETE issue/labels",
    "PATCH issue",
  ]);
  const ticket = newIssue({
    ...TICKET,
    title: "Poll each repo once",
    body: "Body of Poll each repo once",
    labels: ["agent:explore"],
  });
  github.issues.push(ticket);
  mkdirSync(join(root, ".sandcastle"));
  const sessionFile = join(root, "session.jsonl");
  writeFileSync(sessionFile, SESSION);
  return {
    root,
    github,
    ticket,
    settingsFile: join(root, ".sandcastle", ".env"),
    stagedFilesFolder: join(root, ".factory"),
    sessionFile,
  };
}

export function cloneOf(workspace: Workspace, repo: string): void {
  const git = (...args: string[]) => execFileSync("git", ["-C", workspace.root, ...args]);
  git("init", "-q");
  git("remote", "add", "origin", `https://github.com/${repo}.git`);
}

export type Setup = {
  request?: AcceptedExploreRequest;
  shell?: Record<string, string>;
  now?: string;
  clock?: () => Date;
  print?: (text: string) => void;
  agentAnswers?: (workspace: Workspace, say: (line: string) => void) => ExploreAgentAnswer;
};

type Ran = {
  run: ExploreRun;
  requests: URL[];
  asked: Omit<ExploreAgentRequest, "onOutputLine">[];
  staged: { ticket: string; others: string } | undefined;
  printed: string[];
  logged: string[];
  summary: Record<string, unknown> | undefined;
  transcript: string | undefined;
};

export async function exploreIn(
  t: TestContext,
  workspace: Workspace,
  {
    request = POST,
    shell = TOKEN_IN_SHELL,
    now = NOW,
    clock = () => new Date(now),
    print,
    agentAnswers = ({ sessionFile }) => ({ output: reporting(), sessionFile }),
  }: Setup = {},
): Promise<Ran> {
  const { root, github, settingsFile, stagedFilesFolder } = workspace;
  for (const name of LOCAL_SETTINGS) delete process.env[name];
  Object.assign(process.env, shell);
  const logged: string[] = [];
  t.mock.method(console, "error", (line: string) => logged.push(line));
  const localRunsFolder = join(root, ".sandcastle", "logs");
  const requests: URL[] = [];
  const asked: Ran["asked"] = [];
  const printed: string[] = [];
  let staged: Ran["staged"];
  const run = await runExplore(request, {
    async github(input, init) {
      requests.push(new URL(String(input)));
      return github.fetch(input, init);
    },
    async claude({ onOutputLine, ...agentRequest }) {
      asked.push(agentRequest);
      const read = (name: string) => readFileSync(join(stagedFilesFolder, name), "utf8");
      staged = { ticket: read("ticket.md"), others: read("tickets.md") };
      return agentAnswers(workspace, onOutputLine);
    },
    now: clock,
    print: print ?? ((text) => printed.push(text)),
    checkout: root,
    hubFolder: join(root, "hub"),
    home: HOME,
    settingsFile,
    stagedFilesFolder,
    localRunsFolder,
  });
  const files = existsSync(localRunsFolder) ? readdirSync(localRunsFolder) : [];
  const kept = (extension: string): string | undefined => {
    const found = files.filter(
      (name) => name.startsWith(`run-explore-${request.ticket}-`) && name.endsWith(extension),
    );
    assert.ok(found.length <= 1, found.join());
    return found[0] && readFileSync(join(localRunsFolder, found[0]), "utf8");
  };
  const summary = kept(".json");
  return {
    run,
    requests,
    asked,
    staged,
    printed,
    logged,
    summary: summary === undefined ? undefined : JSON.parse(summary),
    transcript: kept(".jsonl"),
  };
}

export async function explore(
  t: TestContext,
  {
    change = () => {},
    session = SESSION,
    ...setup
  }: Setup & { change?: (workspace: Workspace) => void; session?: string } = {},
): Promise<Ran & Workspace> {
  const workspace = newWorkspace(t);
  writeFileSync(workspace.sessionFile, session);
  change(workspace);
  return { ...workspace, ...(await exploreIn(t, workspace, setup)) };
}
