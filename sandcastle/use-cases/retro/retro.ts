import { claudeResultIn } from "../../adapters/claude.ts";
import type { ClaudeResult } from "../../adapters/claude.ts";
import { originRepoOf } from "../../adapters/git/git.ts";
import type { ClaudeSettings } from "../../claude-settings/interface.ts";
import { messageOf } from "./errors.ts";
import { plainLine } from "./report-core.ts";
import { describeMissing, renderRetroReport } from "./proposals.ts";
import { recordRun } from "./run-summary.ts";
import type { RunRecorder } from "./run-summary.ts";
import { fileRetroReport } from "./file.ts";
import type { RetroFilingResult } from "./file.ts";
import { readLocalSetup } from "./local-setup.ts";
import type { RetroCredential } from "./local-setup.ts";
import { checkRetroReport, retroJsonSchema } from "./report.ts";
import type { RetroProposal } from "./report.ts";
import type { RetroRequest } from "./request.ts";
import { stageRetro } from "./stage.ts";
import type { RetroStagingDependencies, StagedRetroCycle } from "./stage.ts";

export type AcceptedRetroRequest = Exclude<RetroRequest, { kind: "refused" }>;

export type Mount = { hostPath: string; sandboxPath: string; readonly: boolean };

export type RetroSandbox = { mounts: Mount[] };

export type RetroAgentRequest = ClaudeSettings & {
  credential: RetroCredential;
  jsonSchema: string;
  branch: string;
  sandbox: RetroSandbox;
  skillsFolder: string;
  onOutputLine: (line: string) => void;
};

export type RetroAgentAnswer = { output: string; sessionFile: string | null };

export type RetroRunDependencies = RetroStagingDependencies & {
  claude: (request: RetroAgentRequest) => Promise<RetroAgentAnswer>;
  print: (report: string) => void;
  checkout: string;
  hubFolder: string;
  home: string;
  settingsFile: string;
};

export type RetroRun =
  | { kind: "printed" }
  | Omit<Extract<RetroFilingResult, { kind: "filed" }>, "runEnd">
  | { kind: "refused"; reason: string }
  | { kind: "failed"; reason: string };

type ReadyRun = {
  request: AcceptedRetroRequest;
  repo: string;
  settings: ClaudeSettings;
  credential: RetroCredential;
};

type AgentAnswer = ({ kind: "answered" } & RetroAgentAnswer) | { kind: "failed"; reason: string };

async function ask(
  claude: RetroRunDependencies["claude"],
  request: Omit<RetroAgentRequest, "onOutputLine">,
): Promise<AgentAnswer> {
  let result: ClaudeResult | undefined;
  const onOutputLine = (line: string): void => {
    result = claudeResultIn(line) ?? result;
  };
  const failed = (reason: string): AgentAnswer => ({
    kind: "failed",
    reason: `the agent failed: ${plainLine(reason)}`,
  });
  try {
    const answer = await claude({ ...request, onOutputLine });
    return result?.kind === "failed" ? failed(result.reason) : { kind: "answered", ...answer };
  } catch (error) {
    if (result?.kind === "answered") return { ...result, sessionFile: null };
    return failed(result?.reason ?? messageOf(error));
  }
}

const printedReport = (
  pr: number,
  { missingRuns }: StagedRetroCycle,
  summary: string,
  proposals: readonly RetroProposal[],
): string =>
  [
    `\n===== RETRO REPORT (PR #${pr}) =====\n`,
    renderRetroReport(summary, proposals),
    "\n## Missing runs",
    ...(missingRuns.length ? missingRuns.map((run) => `- ${describeMissing(run)}`) : ["None."]),
    "\n==========================================\n",
  ].join("\n");

async function retroOver(
  { request, repo, settings, credential }: ReadyRun,
  record: RunRecorder,
  dependencies: RetroRunDependencies,
): Promise<RetroRun> {
  const stopped = (
    kind: "refused" | "failed",
    reason: string,
    { posted } = { posted: false },
  ): RetroRun => {
    record.fail(plainLine(reason), { posted });
    return { kind, reason };
  };
  const { github, claude, print, checkout, home, hubFolder } = dependencies;
  const willPost = request.kind === "post";
  const staging = await stageRetro({ kind: "pr", repo, pr: request.pr, willPost }, dependencies);
  if (staging.kind !== "staged") {
    return stopped(staging.kind === "refused" ? "refused" : "failed", staging.reason);
  }
  const { cycle } = staging;

  const answer = await ask(claude, {
    ...settings,
    credential,
    jsonSchema: retroJsonSchema,
    sandbox: { mounts: [{ hostPath: hubFolder, sandboxPath: hubFolder, readonly: true }] },
    skillsFolder: hubFolder,
    branch: `sandcastle-retro/pr-${request.pr}`,
  });
  if (answer.kind === "failed") return stopped("failed", answer.reason);
  record.session({
    iterations: answer.sessionFile ? [{ sessionFilePath: answer.sessionFile }] : [],
  });

  const report = checkRetroReport({ output: answer.output, repo: cycle.repo }, { checkout, home });
  if (report.kind === "invalid") {
    return stopped("failed", `invalid report: ${report.errors.join("; ")}`);
  }
  const { summary, proposals } = report;
  print(printedReport(request.pr, cycle, summary, proposals));
  if (!willPost) {
    record.end("report", `${proposals.length} proposals`);
    return { kind: "printed" };
  }

  const { runEnd, ...filing } = await fileRetroReport(
    { cycle, summary, ranked: proposals },
    { github },
  );
  if (filing.kind !== "filed") return stopped("failed", runEnd.detail, runEnd);
  record.end("report", runEnd.detail);
  return filing;
}

export async function runRetro(
  request: AcceptedRetroRequest,
  dependencies: RetroRunDependencies,
): Promise<RetroRun> {
  const setup = readLocalSetup(dependencies.settingsFile);
  if (setup.kind === "refused") return setup;
  const { settings, credential } = setup;
  const { checkout } = dependencies;
  const repo = request.repo ?? (await originRepoOf(checkout));
  if (!repo) {
    const reason = `the origin of ${checkout} is not a GitHub repo: name the PR's repo with --repo owner/name`;
    return { kind: "refused", reason };
  }

  const record = recordRun({
    task: "retro",
    repo,
    target: { kind: "pr", number: request.pr },
    model: settings.model,
    posted: request.kind === "post",
    dir: dependencies.localRunsFolder,
  });
  const write = (exitCode: number): void => {
    const file = record.write(exitCode);
    if (file) console.error(`[retro] run summary: ${file}`);
  };
  process.once("exit", write);
  let codeIfUnexplained = 1;
  try {
    const run = await retroOver({ request, repo, settings, credential }, record, dependencies);
    codeIfUnexplained = 0;
    return run;
  } finally {
    process.off("exit", write);
    write(codeIfUnexplained);
  }
}
