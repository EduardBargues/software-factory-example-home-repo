import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runImplement } from "../../interface.ts";
import type {
  AcceptedImplementRequest,
  ImplementAgentAnswer,
  ImplementAgentRequest,
  ImplementRun,
} from "../../interface.ts";
import { aHubClone } from "../fakes/hub.ts";
import type { FakeHub } from "../fakes/hub.ts";
import { SUMMARY, aShopWithATicket } from "./dsl.ts";
import type { Shop } from "./dsl.ts";

export const DRY_RUN = { kind: "dry-run", ticket: 12, repo: "acme/shop" } as const;
export const POST = { ...DRY_RUN, kind: "post" } as const;
export const BRANCH = "sandcastle-implement/issue-12";
export const TOKEN_IN_SHELL = { CLAUDE_CODE_OAUTH_TOKEN: "shell-token" };

export const SESSION = `${JSON.stringify({
  type: "assistant",
  message: { id: "m1", usage: { input_tokens: 5, output_tokens: 7 } },
})}\n`;

type Agent = {
  shop: Shop;
  say: (line: string) => void;
  answer: (output?: string) => ImplementAgentAnswer;
};

type Setup = {
  request?: AcceptedImplementRequest;
  shell?: Record<string, string>;
  settingsFile?: string;
  isGithubTokenInFile?: boolean;
  isSettingsFileUnreadable?: boolean;
  change?: (shop: Shop) => void | Promise<void>;
  session?: string;
  agent?: (agent: Agent) => ImplementAgentAnswer;
  print?: (text: string) => void;
  hub?: FakeHub;
  hubChange?: (hub: FakeHub) => void;
};

type Asked = Omit<ImplementAgentRequest, "onOutputLine">;

type Ran = {
  shop: Shop;
  hub: FakeHub;
  run: ImplementRun;
  requests: number;
  asked: Asked[];
  startedAt: string | undefined;
  staged: string | undefined;
  printed: string[];
  logged: string[];
  summary: Record<string, unknown> | undefined;
  transcript: string | undefined;
};

const LOCAL_SETTINGS = [
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "SANDCASTLE_IMPLEMENT_MODEL",
  "SANDCASTLE_IMPLEMENT_MAX_TURNS",
];

export const build = (shop: Shop): string => shop.commit(BRANCH, { "src/poll.py": "poll()\n" });

const buildAndAnswer = ({ shop, answer }: Agent): ImplementAgentAnswer => {
  build(shop);
  return answer();
};

export async function implement(
  t: TestContext,
  {
    request = DRY_RUN,
    shell = TOKEN_IN_SHELL,
    settingsFile,
    isGithubTokenInFile = false,
    isSettingsFileUnreadable = false,
    change = () => {},
    session = SESSION,
    agent = buildAndAnswer,
    print,
    hub: givenHub,
    hubChange = () => {},
  }: Setup = {},
): Promise<Ran> {
  const shop = aShopWithATicket(t);
  const hub = givenHub ?? aHubClone(shop.root);
  hubChange(hub);
  await change(shop);
  for (const name of LOCAL_SETTINGS) delete process.env[name];
  Object.assign(process.env, shell);
  const configFolder = join(shop.checkout, ".sandcastle");
  mkdirSync(configFolder);
  const settings = join(configFolder, ".env");
  if (settingsFile !== undefined) writeFileSync(settings, settingsFile);
  if (isGithubTokenInFile) {
    writeFileSync(settings, `GH_TOKEN=${process.env.GH_TOKEN}\n`);
    process.env.GH_TOKEN = "";
  }
  if (isSettingsFileUnreadable) mkdirSync(settings);
  const sessionFile = join(configFolder, "session.jsonl");
  writeFileSync(sessionFile, session);
  const localRunsFolder = join(configFolder, "logs");

  const asked: Asked[] = [];
  const printed: string[] = [];
  let startedAt: string | undefined;
  let staged: string | undefined;
  let requests = 0;
  const logged: string[] = [];
  t.mock.method(console, "error", (line: string) => logged.push(line));
  const exitListeners = process.listenerCount("exit");
  const run = await runImplement(request, {
    async github(input, init) {
      requests++;
      return shop.github.fetch(input, init);
    },
    async claude({ onOutputLine, ...agentRequest }) {
      asked.push(agentRequest);
      startedAt = shop.git("rev-parse", `refs/heads/${agentRequest.branch}`);
      staged = readFileSync(join(shop.checkout, ".factory", "ticket.md"), "utf8");
      const answer = (output = SUMMARY) => ({ output, sessionFile, uncommittedWorktree: null });
      return agent({ shop, say: onOutputLine, answer });
    },
    print: print ?? ((text) => printed.push(text)),
    checkout: shop.checkout,
    hubFolder: hub.folder,
    factoryFolder: hub.factoryFolder,
    settingsFile: settings,
    localRunsFolder,
  });
  assert.equal(process.listenerCount("exit"), exitListeners);
  const files = existsSync(localRunsFolder) ? readdirSync(localRunsFolder) : [];
  const read = (extension: string): string | undefined => {
    const found = files.filter(
      (name) => name.startsWith(`run-implement-${request.ticket}-`) && name.endsWith(extension),
    );
    assert.ok(found.length <= 1, found.join());
    return found[0] && readFileSync(join(localRunsFolder, found[0]), "utf8");
  };
  const summary = read(".json");
  return {
    shop,
    hub,
    run,
    requests,
    asked,
    startedAt,
    staged,
    printed,
    logged,
    summary: summary === undefined ? undefined : JSON.parse(summary),
    transcript: read(".jsonl"),
  };
}
