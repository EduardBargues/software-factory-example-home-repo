import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { runReview } from "../../interface.ts";
import type {
  AcceptedReviewRequest,
  ReviewAgentAnswer,
  ReviewAgentRequest,
  ReviewRun,
} from "../../interface.ts";
import { aHubClone } from "../fakes/hub.ts";
import type { FakeHub } from "../fakes/hub.ts";
import { HOME, aShopWithAPr, report } from "./dsl.ts";
import type { Shop } from "./dsl.ts";

export const DRY_RUN = { kind: "dry-run", pr: 9, repo: "acme/shop" } as const;
export const POST = { ...DRY_RUN, kind: "post" } as const;
export const TOKEN_IN_SHELL = { CLAUDE_CODE_OAUTH_TOKEN: "shell-token" };

export const SESSION = `${JSON.stringify({
  type: "assistant",
  message: { id: "m1", usage: { input_tokens: 5, output_tokens: 7 } },
})}\n`;

type Agent = {
  shop: Shop;
  say: (line: string) => void;
  answer: (output: string) => ReviewAgentAnswer;
};

type Setup = {
  request?: AcceptedReviewRequest;
  shell?: Record<string, string>;
  settingsFile?: string;
  isGithubTokenInFile?: boolean;
  isSettingsFileUnreadable?: boolean;
  change?: (shop: Shop) => void;
  session?: string;
  agent?: (agent: Agent) => ReviewAgentAnswer;
  print?: (text: string) => void;
  hub?: FakeHub;
  hubChange?: (hub: FakeHub) => void;
};

type Asked = Omit<ReviewAgentRequest, "onOutputLine">;

type Ran = {
  shop: Shop;
  hub: FakeHub;
  run: ReviewRun;
  requests: number;
  asked: Asked[];
  startedAt: string | undefined;
  printed: string[];
  logged: string[];
  summary: Record<string, unknown> | undefined;
  transcript: string | undefined;
};

const LOCAL_SETTINGS = [
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "SANDCASTLE_REVIEW_MODEL",
  "SANDCASTLE_REVIEW_MAX_TURNS",
];

export async function review(
  t: TestContext,
  {
    request = DRY_RUN,
    shell = TOKEN_IN_SHELL,
    settingsFile,
    isGithubTokenInFile = false,
    isSettingsFileUnreadable = false,
    change = () => {},
    session = SESSION,
    agent = ({ answer }) => answer(report()),
    print,
    hub: givenHub,
    hubChange = () => {},
  }: Setup = {},
): Promise<Ran> {
  const shop = aShopWithAPr(t, { labels: ["sf:local"] });
  shop.git("checkout", "--quiet", "main");
  shop.git("branch", "--quiet", "--delete", "--force", shop.pull.branch);
  const hub = givenHub ?? aHubClone(dirname(shop.checkout));
  hubChange(hub);
  change(shop);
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
  let requests = 0;
  const logged: string[] = [];
  t.mock.method(console, "error", (line: string) => logged.push(line));
  const run = await runReview(request, {
    async github(input, init) {
      requests++;
      return shop.fetch(input, init);
    },
    async claude({ onOutputLine, ...agentRequest }) {
      asked.push(agentRequest);
      startedAt = shop.git("rev-parse", `refs/heads/${agentRequest.branch}`);
      const answer = (output: string) => ({ output, sessionFile, uncommittedWorktree: null });
      return agent({ shop, say: onOutputLine, answer });
    },
    print: print ?? ((text) => printed.push(text)),
    checkout: shop.checkout,
    hubFolder: hub.folder,
    factoryFolder: hub.factoryFolder,
    home: HOME,
    settingsFile: settings,
    localRunsFolder,
  });
  const files = existsSync(localRunsFolder) ? readdirSync(localRunsFolder) : [];
  const read = (extension: string): string | undefined => {
    const found = files.filter(
      (name) => name.startsWith(`run-review-${request.pr}-`) && name.endsWith(extension),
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
    printed,
    logged,
    summary: summary === undefined ? undefined : JSON.parse(summary),
    transcript: read(".jsonl"),
  };
}
