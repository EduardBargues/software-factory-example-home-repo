import { join, resolve } from "node:path";
import type { claudeCode, RunOptions, RunResult } from "@ai-hero/sandcastle";
import type { SeatbeltOptions } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { firstLineOf, messageOf } from "../errors.ts";
import type { Gh } from "../gh.ts";
import { stageRetro, viewPr } from "../retro-stage.ts";
import { recordRunOnExit, repoOf } from "../run-summary.ts";
import type { OnExit } from "../run-summary.ts";
import { hubSkills } from "../sandbox-provisioning.ts";
import { postRetro } from "./post.ts";
import { buildRetroReport, retroJsonSchema } from "./report.ts";

const DEFAULT_MODEL = "claude-opus-5-6";
const DEFAULT_MAX_TURNS = 80;
const STACK = "python";
const ENGINE_DIR = join(import.meta.dirname, "..");
const HUB_PROMPT = join(ENGINE_DIR, "..", "prompts", STACK, "retro.prompt.md");
const STAGE = join(".factory", "retro");
const CREDENTIALS = ["CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY"];

type Deps = {
  gh: Gh;
  sandcastle: {
    run: (options: RunOptions) => Promise<Pick<RunResult, "stdout" | "iterations">>;
    claudeCode: typeof claudeCode;
    seatbelt: (options: SeatbeltOptions) => RunOptions["sandbox"];
  };
  env: NodeJS.ProcessEnv;
  loadEnvFile: (path: string) => void;
  root: string;
  home: string;
  now: () => Date;
  onExit: OnExit;
};

type Request = { pr: string; repo: string | null; post: boolean };

function requestFrom(args: readonly string[]): Request | { refusal: string } {
  let repo: string | null = null;
  let pr: string | null = null;
  let post = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--dry-run") continue;
    if (a === "--post") post = true;
    else if (a === "--repo") repo = args[++i] ?? null;
    else if (a !== undefined && /^\d+$/.test(a)) pr = a;
    else return { refusal: `Unknown argument: ${a}` };
  }
  return pr
    ? { pr, repo, post }
    : { refusal: "Usage: node run-retro.ts <pr-number> [--repo owner/name] [--post]" };
}

function credentialsIn(env: NodeJS.ProcessEnv): Record<string, string> {
  const found: Record<string, string> = {};
  for (const k of CREDENTIALS) {
    const v = env[k];
    if (v) found[k] = v;
  }
  return found;
}

export async function runRetro(args: readonly string[], deps: Deps): Promise<number> {
  const { gh, sandcastle, env, home } = deps;
  const model = env.SANDCASTLE_RETRO_MODEL ?? DEFAULT_MODEL;
  const maxTurns = Number(env.SANDCASTLE_RETRO_MAX_TURNS ?? DEFAULT_MAX_TURNS);
  const repoRoot = resolve(env.SANDCASTLE_TARGET_REPO ?? deps.root);
  const configDir = resolve(env.SANDCASTLE_CONFIG_DIR ?? join(repoRoot, ".sandcastle"));
  const promptFile = resolve(env.SANDCASTLE_PROMPT ?? HUB_PROMPT);
  const logsDir = join(configDir, "logs");
  try {
    deps.loadEnvFile(join(configDir, ".env"));
  } catch {}

  const request = requestFrom(args);
  if ("refusal" in request) {
    console.error(request.refusal);
    return 2;
  }

  const rawPr = viewPr(gh, request.pr, request.repo);
  const pr = rawPr.number;
  const runRecord = recordRunOnExit(
    {
      task: "retro",
      repo: repoOf(rawPr.url),
      target: { kind: "pr", number: pr },
      model,
      posted: request.post,
      dir: logsDir,
    },
    deps.now,
    deps.onExit,
  );
  const origin = stageRetro(gh, rawPr, { stageDir: join(repoRoot, STAGE), logsDir });

  const credentials = credentialsIn(env);
  if (Object.keys(credentials).length === 0) {
    console.error(
      "[retro] No sandbox credential found. The Seatbelt sandbox can't use your\n" +
        "Keychain login — it needs a token in the environment. On the host, run:\n" +
        "    claude setup-token            # then: export CLAUDE_CODE_OAUTH_TOKEN=<token>  (subscription)\n" +
        "  or export ANTHROPIC_API_KEY=<key>   (API billing).\n" +
        "Then re-run. (Source it from your secret manager — do not hardcode or commit it.)",
    );
    return 3;
  }

  console.error(`[retro] PR #${pr} — sandcastle Seatbelt sandbox, model ${model}…`);
  const skills = hubSkills(ENGINE_DIR);
  const result = await sandcastle.run({
    agent: sandcastle.claudeCode(model, {
      permissionMode: "plan",
      maxTurns,
      extraArgs: [
        "--allowedTools",
        "Read Grep Glob Skill",
        "--disallowedTools",
        "Bash Edit Write WebFetch WebSearch NotebookEdit",
        ...skills.args,
        "--json-schema",
        retroJsonSchema,
      ],
    }),
    sandbox: sandcastle.seatbelt({ env: credentials, mounts: [skills.mount] }),
    cwd: repoRoot,
    branchStrategy: { type: "branch", branch: `sandcastle-retro/pr-${pr}` },
    copyToWorktree: [STAGE],
    promptFile,
    maxIterations: 1,
  });
  runRecord.session(result);

  const report = buildRetroReport(result.stdout, { repoRoot, home });
  if (!report.ok) {
    console.error(`[retro] PR #${pr}: the agent's retro report is INVALID — nothing filed:`);
    for (const e of report.errors) console.error(`  - ${e}`);
    runRecord.fail(`invalid report: ${report.errors.join("; ")}`);
    return 1;
  }
  const { summary, proposals } = report;

  console.log(`\n===== RETRO REPORT (PR #${pr}) =====\n`);
  console.log(report.body);
  console.log(
    `\n## Missing runs\n${origin.missing.length ? origin.missing.map((m) => `- ${m}`).join("\n") : "None."}`,
  );
  console.log("\n==========================================\n");

  if (!request.post) {
    runRecord.end("report", `${proposals.length} proposals`);
    console.error("[retro] dry run — filed nothing. Re-run with --post to file the retro ticket.");
    return 0;
  }

  try {
    const filed = postRetro({ origin, summary, proposals }, gh);
    runRecord.end(
      "report",
      `filed ${filed.ticket.url} with ${filed.subIssues.length} sub-issues, ${filed.recurred.length} seen before`,
    );
    console.error(`[retro] filed ${filed.ticket.url}`);
    for (const s of filed.subIssues) console.error(`  - ${s.url}`);
    for (const s of filed.recurred) console.error(`  - ${s.url} (seen before: commented)`);
    return 0;
  } catch (err) {
    console.error(`[retro] PR #${pr}: filing failed — ${messageOf(err)}`);
    runRecord.fail(`filing failed: ${firstLineOf(err)}`);
    return 1;
  }
}
