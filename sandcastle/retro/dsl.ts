import { mock } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";
import { claudeCode } from "@ai-hero/sandcastle";
import type { RunOptions } from "@ai-hero/sandcastle";
import { noSandbox } from "@ai-hero/sandcastle/sandboxes/no-sandbox";
import type { SeatbeltOptions } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { fakeGitHub, timesAsked } from "./github-fake.ts";
import type { GitHubRecord, GitHubSetup, OpenIssue, Request } from "./github-fake.ts";
import type { RetroProposal } from "./report.ts";
import { parseRetroReportRequest, parseRetroRequest, runRetro, runRetroReport } from "./seam.ts";
import type { RetroDeps, RetroReportRequest, RetroRequest } from "./seam.ts";

const HUB = join(import.meta.dirname, "..", "..");
const HOME = "/opt/dev";

type World = {
  request: RetroRequest | RetroReportRequest | null;
  github: GitHubRecord;
  agentRuns: RunOptions[];
  sandboxes: SeatbeltOptions[];
  stdout: string;
  stderr: string;
  exitCode: number | null;
};

type Scenario = {
  root: string;
  configDir: string;
  cwd: string;
  env: RetroDeps["env"];
  agentSays: string | Error;
  sessionIsLost: boolean;
  github: GitHubSetup;
  world: World;
};

const PROPOSAL: RetroProposal = {
  title: "Lint bans bare except",
  layer: "automated-check",
  repo: "owner/child",
  problem: "Review fixed a bare except.",
  evidence: [{ cites: "review run 3", happened: "fixed a bare except" }],
  change: "Enable ruff rule E722.",
  paths: ["pyproject.toml"],
  impact: { level: "medium", reason: "one redone turn" },
  effort: { size: "S", reason: "one line" },
  worth_a_ticket: true,
};

const report = (proposals: readonly unknown[], summary = "Clean cycle."): string =>
  JSON.stringify({ summary, proposals });

const proposing = (changes: readonly object[]): string =>
  report(changes.map((change) => ({ ...PROPOSAL, ...change })));

const logsDir = (s: Scenario): string => join(s.configDir, "logs");
const reportFile = (s: Scenario): string => join(s.root, "report.json");
const bodyFile = (s: Scenario): string => join(s.root, "body.md");
const originFile = (s: Scenario): string => join(s.root, "origin.json");

function write(file: string, text: string): void {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text, "utf8");
}

export const given = {
  the_pr_will_be_closed(t: TestContext): Scenario {
    const root = mkdtempSync(join(tmpdir(), "retro-"));
    t.after(() => rmSync(root, { recursive: true }));
    return {
      root,
      configDir: join(root, ".sandcastle"),
      cwd: root,
      env: { CLAUDE_CODE_OAUTH_TOKEN: "oauth-token" },
      agentSays: report([]),
      sessionIsLost: false,
      github: { issues: [], hasTicket: true, lostRun: false, refusals: [] },
      world: {
        request: null,
        github: { calls: [], posts: [] },
        agentRuns: [],
        sandboxes: [],
        stdout: "",
        stderr: "",
        exitCode: null,
      },
    };
  },
  the_pr_will_name_no_ticket(s: Scenario): void {
    s.github.hasTicket = false;
  },
  a_run_will_have_expired(s: Scenario): void {
    s.github.lostRun = true;
  },
  a_local_run_will_be_kept(s: Scenario, file: string): void {
    write(join(logsDir(s), file), "{}");
  },
  the_environment_will_hold(s: Scenario, env: RetroDeps["env"]): void {
    s.env = env;
  },
  the_environment_will_name_the_repo_and_its_config_folder(s: Scenario): void {
    s.cwd = tmpdir();
    s.configDir = join(s.root, "config");
    s.env.SANDCASTLE_TARGET_REPO = s.root;
    s.env.SANDCASTLE_CONFIG_DIR = s.configDir;
  },
  the_env_file_will_hold(s: Scenario, text: string): void {
    write(join(s.configDir, ".env"), text);
  },
  the_agent_will_propose_a_change(s: Scenario): void {
    s.agentSays = proposing([{}]);
  },
  the_agent_will_propose(s: Scenario, ...proposals: Partial<RetroProposal>[]): void {
    s.agentSays = proposing(proposals);
  },
  the_agent_will_send_malformed_proposals(
    s: Scenario,
    ...proposals: Record<string, unknown>[]
  ): void {
    s.agentSays = proposing(proposals);
  },
  the_agent_will_sum_up(s: Scenario, summary: string): void {
    s.agentSays = report([], summary);
  },
  the_agent_will_say(s: Scenario, text: string): void {
    s.agentSays = text;
  },
  the_agent_session_will_be_lost(s: Scenario): void {
    s.sessionIsLost = true;
  },
  the_agent_will_crash(s: Scenario, error: string): void {
    s.agentSays = new Error(error);
  },
  github_will_hold(s: Scenario, ...issues: OpenIssue[]): void {
    s.github.issues.push(...issues);
  },
  github_will_refuse_to(s: Scenario, asked: Request, error: string): void {
    s.github.refusals.push({ asked, error });
  },
};

async function observe(s: Scenario, enter: () => number | Promise<number>): Promise<void> {
  const { world } = s;
  const out = mock.method(console, "log", (line: string) => {
    world.stdout += `${line}\n`;
  });
  const err = mock.method(console, "error", (line: string) => {
    world.stderr += `${line}\n`;
  });
  try {
    world.exitCode = await enter();
  } catch (e) {
    world.exitCode = 1;
    world.stderr += `${String(e)}\n`;
  } finally {
    out.mock.restore();
    err.mock.restore();
  }
}

const reportCommand = (s: Scenario, request: RetroReportRequest): Promise<void> =>
  observe(s, () =>
    runRetroReport(request, { gh: fakeGitHub(s.github, s.world.github), root: s.cwd, home: HOME }),
  );

function agentRun(s: Scenario, options: RunOptions) {
  s.world.agentRuns.push(options);
  if (s.agentSays instanceof Error) throw s.agentSays;
  const sessionFilePath = join(s.root, "session.jsonl");
  if (!s.sessionIsLost) write(sessionFilePath, '{"type":"user"}');
  return { stdout: s.agentSays, iterations: [{ sessionFilePath }] };
}

async function retroRun(s: Scenario, request: RetroRequest): Promise<void> {
  const exits: ((code: number) => void)[] = [];
  const minutes = [0, 1];
  const seatbelt = (options: SeatbeltOptions = {}) => {
    s.world.sandboxes.push(options);
    return noSandbox();
  };
  await observe(s, () =>
    runRetro(request, {
      gh: fakeGitHub(s.github, s.world.github),
      sandcastle: { run: async (options) => agentRun(s, options), claudeCode, seatbelt },
      env: s.env,
      loadEnvFile(path) {
        s.env = Object.assign(s.env, { ...parseEnv(readFileSync(path, "utf8")), ...s.env });
      },
      root: s.cwd,
      home: HOME,
      now: () => new Date(Date.UTC(2026, 11, 24, 10, minutes.shift())),
      onExit: (listener) => exits.push(listener),
    }),
  );
  await observe(s, () => {
    const code = s.world.exitCode ?? 0;
    for (const listener of exits) listener(code);
    return code;
  });
}

export const when = {
  the_developer_types(s: Scenario, ...args: string[]): void {
    s.world.request = parseRetroRequest(args);
  },
  the_cloud_types(s: Scenario, ...args: string[]): void {
    s.world.request = parseRetroReportRequest(args);
  },
  async the_developer_dry_runs_retro(s: Scenario, repo: string | null = null): Promise<void> {
    await retroRun(s, { kind: "dry-run", pr: "9", repo });
  },
  async the_developer_posts_the_retro(s: Scenario): Promise<void> {
    await retroRun(s, { kind: "post", pr: "9", repo: null });
  },
  async the_developer_runs_a_refused_retro(s: Scenario, reason: string): Promise<void> {
    await retroRun(s, { kind: "refused", reason });
  },
  async the_cloud_stages_the_cycle(s: Scenario): Promise<void> {
    await reportCommand(s, {
      kind: "stage",
      pr: "9",
      repo: "owner/child",
      originFile: originFile(s),
    });
  },
  async the_cloud_posts_the_report(s: Scenario): Promise<void> {
    write(reportFile(s), String(s.agentSays));
    await reportCommand(s, {
      kind: "post",
      reportFile: reportFile(s),
      originFile: originFile(s),
    });
  },
  async the_cloud_renders_the_report(s: Scenario): Promise<void> {
    write(reportFile(s), String(s.agentSays));
    await reportCommand(s, {
      kind: "render",
      reportFile: reportFile(s),
      bodyFile: bodyFile(s),
    });
  },
  async the_cloud_asks_for_the_schema(s: Scenario): Promise<void> {
    await reportCommand(s, { kind: "schema" });
  },
  async the_cloud_runs_a_refused_command(s: Scenario, reason: string): Promise<void> {
    await reportCommand(s, { kind: "refused", reason });
  },
};

const includes = (text: string, part: string): void => assert.ok(text.includes(part), text);

const theAgentRun = (s: Scenario): RunOptions => {
  const [run, ...more] = s.world.agentRuns;
  assert.ok(run && more.length === 0, `${s.world.agentRuns.length} agent runs`);
  return run;
};

const recordedRuns = (s: Scenario): string[] => {
  const files = readdirSync(s.root, { recursive: true, encoding: "utf8" });
  return files
    .map((f) => join(s.root, f))
    .filter((f) => f.startsWith(join(logsDir(s), "run-retro-")));
};

export const outcome = {
  the_request_was(s: Scenario, request: RetroRequest | RetroReportRequest): void {
    assert.deepEqual(s.world.request, request);
  },
  it_exited_with(s: Scenario, code: number): void {
    assert.equal(s.world.exitCode, code, s.world.stderr);
  },
  it_printed(s: Scenario, text: string): void {
    includes(s.world.stdout, text);
  },
  it_printed_only(s: Scenario, text: string): void {
    assert.equal(s.world.stdout, text);
  },
  it_printed_the_report_schema(s: Scenario): void {
    const schema = JSON.parse(s.world.stdout);
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.required, ["summary", "proposals"]);
    const { items, description } = schema.properties.proposals;
    assert.match(description, /none is left out/);
    assert.ok(items.properties.layer.enum.includes("ticket-quality"));
    assert.deepEqual(items.properties.impact.required, ["level", "reason"]);
  },
  it_reported(s: Scenario, text: string): void {
    includes(s.world.stderr, text);
  },
  it_reported_only(s: Scenario, text: string): void {
    assert.equal(s.world.stderr, text);
  },
  it_rejected_only(s: Scenario, fields: string[]): void {
    const errors = s.world.stderr.split("\n").filter((l) => l.startsWith("  - "));
    assert.deepEqual(
      errors.map((l) => l.slice(4, l.indexOf(": "))),
      fields,
      s.world.stderr,
    );
  },
  the_proposals_were_printed_in_order(s: Scenario, titles: string[]): void {
    const printed = [...s.world.stdout.matchAll(/^### (.+)$/gm)].map((m) => m[1]);
    assert.deepEqual(printed, titles);
  },
  nothing_was_filed(s: Scenario): void {
    assert.deepEqual(s.world.github.posts, []);
  },
  github_received(s: Scenario, endpoints: string[]): void {
    const { posts } = s.world.github;
    assert.deepEqual(
      posts.map((p) => p.endpoint),
      endpoints,
    );
  },
  github_was_not_asked(s: Scenario): void {
    assert.deepEqual(s.world.github.calls, []);
  },
  github_was_asked_only_once_to(s: Scenario, asked: Request): void {
    assert.equal(timesAsked(s.world.github, asked), 1);
  },
  the_sub_issues_were_linked(s: Scenario, ids: number[]): void {
    const linked = s.world.github.posts.map((p) => p.subIssueId).filter((id) => id !== null);
    assert.deepEqual(linked, ids);
  },
  an_issue_was_filed(
    s: Scenario,
    issue: { title: string; labels: string[] } & ({ body: string } | { saying: string[] }),
  ): void {
    const filed = s.world.github.posts.find((p) => p.title === issue.title);
    assert.ok(filed, `not filed: ${issue.title}`);
    assert.deepEqual(filed.labels, issue.labels);
    if ("body" in issue) assert.equal(filed.body, issue.body);
    else for (const text of issue.saying) includes(filed.body, text);
  },
  a_comment_was_posted(s: Scenario, body: string): void {
    const comments = s.world.github.posts.filter((p) => p.endpoint.endsWith("/comments"));
    assert.deepEqual(
      comments.map((c) => c.body),
      [body],
    );
  },
  the_pr_was_read_from(s: Scenario, repoArgs: string[]): void {
    const read = s.world.github.calls.find((c) => c[0] === "pr" && c[1] === "view");
    assert.deepEqual(read?.slice(2, read.indexOf("--json")), ["9", ...repoArgs]);
  },
  no_agent_ran(s: Scenario): void {
    assert.deepEqual(s.world.agentRuns, []);
  },
  the_agent_ran(s: Scenario, run: { model: string; turns: number; prompt?: string }): void {
    const { agent, promptFile, copyToWorktree, branchStrategy, maxIterations, cwd } =
      theAgentRun(s);
    const { command } = agent.buildPrintCommand({ prompt: "", dangerouslySkipPermissions: false });
    for (const text of [
      run.model,
      `--max-turns ${run.turns}`,
      "--permission-mode plan",
      "Read Grep Glob Skill",
      "Bash Edit Write WebFetch WebSearch NotebookEdit",
      "--json-schema",
      HUB,
    ]) {
      includes(command, text);
    }
    assert.equal(promptFile, run.prompt ?? join(HUB, "prompts", "python", "retro.prompt.md"));
    assert.deepEqual(copyToWorktree, [join(".factory", "retro")]);
    assert.deepEqual(branchStrategy, { type: "branch", branch: "sandcastle-retro/pr-9" });
    assert.equal(maxIterations, 1);
    assert.equal(cwd, s.root);
  },
  the_sandbox_held_only(s: Scenario, env: Record<string, string>): void {
    const mounts = [{ hostPath: HUB, sandboxPath: HUB, readonly: true }];
    assert.deepEqual(s.world.sandboxes, [{ env, mounts }]);
  },
  the_run_was_recorded(
    s: Scenario,
    run: { outcome: "report" | "failure"; detail: string; posted: boolean },
  ): void {
    const [summary = "", ...others] = recordedRuns(s).filter((f) => f.endsWith(".json"));
    assert.deepEqual(others, []);
    const {
      outcome: ended,
      detail,
      posted,
      target,
      duration_ms,
    } = JSON.parse(readFileSync(summary, "utf8"));
    assert.deepEqual({ outcome: ended, detail, posted }, run);
    assert.deepEqual(target, { kind: "pr", number: 9 });
    assert.equal(duration_ms, 60_000);
  },
  the_transcript_was_kept(s: Scenario): void {
    assert.equal(recordedRuns(s).filter((f) => f.endsWith(".jsonl")).length, 1);
  },
  no_transcript_was_kept(s: Scenario): void {
    assert.deepEqual(
      recordedRuns(s).filter((f) => f.endsWith(".jsonl")),
      [],
    );
  },
  no_run_was_recorded(s: Scenario): void {
    assert.deepEqual(recordedRuns(s), []);
  },
  the_body_file_held(s: Scenario, text: string): void {
    assert.equal(readFileSync(bodyFile(s), "utf8"), text);
  },
  the_origin_file_named(s: Scenario, origin: { ticket: number; pr: number; runs: string[] }): void {
    const { ticket, pr, runs } = JSON.parse(readFileSync(originFile(s), "utf8"));
    assert.deepEqual(
      { ticket: ticket.number, pr: pr.number, runs: runs.map((r: { name: string }) => r.name) },
      origin,
    );
  },
};
