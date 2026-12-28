import { z } from "zod";
import { GithubError } from "../../adapters/github/client.ts";
import { repoOfCheckout } from "../../adapters/github/repos.ts";
import type { ClaudeSettings } from "../../claude-settings/interface.ts";
import { messageOf } from "../../errors.ts";
import { plainLine } from "../../report-core.ts";
import { describeMissing, renderRetroReport } from "../../retro-report.ts";
import { recordRun } from "../../run-summary.ts";
import type { RunRecorder } from "../../run-summary.ts";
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

export type RetroAgentRequest = ClaudeSettings & {
  credential: RetroCredential;
  jsonSchema: string;
  branch: string;
  onOutputLine: (line: string) => void;
};

export type RetroAgentAnswer = { output: string; sessionFile: string | null };

export type RetroRunDependencies = RetroStagingDependencies & {
  claude: (request: RetroAgentRequest) => Promise<RetroAgentAnswer>;
  print: (report: string) => void;
  checkout: string;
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

const claudeResult = z.union([
  z
    .object({ type: z.literal("result"), errors: z.array(z.string()).min(1) })
    .transform(({ errors }) => ({ kind: "failed" as const, reason: errors.join("; ") })),
  z
    .object({ type: z.literal("result"), is_error: z.boolean(), result: z.string() })
    .transform(({ is_error, result }) =>
      is_error
        ? { kind: "failed" as const, reason: result }
        : { kind: "answered" as const, output: result, sessionFile: null },
    ),
]);

function resultIn(line: string): AgentAnswer | undefined {
  try {
    return claudeResult.safeParse(JSON.parse(line)).data;
  } catch {
    return undefined;
  }
}

async function ask(
  claude: RetroRunDependencies["claude"],
  request: Omit<RetroAgentRequest, "onOutputLine">,
): Promise<AgentAnswer> {
  let result: AgentAnswer | undefined;
  const onOutputLine = (line: string): void => {
    result = resultIn(line) ?? result;
  };
  try {
    return { kind: "answered", ...(await claude({ ...request, onOutputLine })) };
  } catch (error) {
    if (result?.kind === "answered") return result;
    const reason = plainLine(result?.reason ?? messageOf(error));
    return { kind: "failed", reason: `the agent failed: ${reason}` };
  }
}

const printedReport = (
  { pr, missingRuns }: StagedRetroCycle,
  summary: string,
  proposals: readonly RetroProposal[],
): string =>
  [
    `\n===== RETRO REPORT (PR #${pr.number}) =====\n`,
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
  const { github, claude, print, checkout, home } = dependencies;
  const willPost = request.kind === "post";
  const staging = await stageRetro({ repo, pr: request.pr, willPost }, dependencies);
  if (staging.kind !== "staged") {
    return stopped(staging.kind === "refused" ? "refused" : "failed", staging.reason);
  }
  const { cycle } = staging;

  const answer = await ask(claude, {
    ...settings,
    credential,
    jsonSchema: retroJsonSchema,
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
  print(printedReport(cycle, summary, proposals));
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
  let repo: string;
  try {
    repo = request.repo ?? (await repoOfCheckout(dependencies.checkout));
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    return { kind: "failed", reason: `can't read the checkout's repo: ${error.failure.reason}` };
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
  let threw = true;
  try {
    const run = await retroOver({ request, repo, settings, credential }, record, dependencies);
    threw = false;
    return run;
  } finally {
    process.off("exit", write);
    write(threw ? 1 : 0);
  }
}
