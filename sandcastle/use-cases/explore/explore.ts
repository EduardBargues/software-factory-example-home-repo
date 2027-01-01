import { claudeResultIn } from "../../adapters/claude.ts";
import type { ClaudeResult } from "../../adapters/claude.ts";
import { originRepoOf } from "../../adapters/git/git.ts";
import type { IssueRef } from "../../adapters/github/client.ts";
import type { ClaudeSettings } from "../../claude-settings/interface.ts";
import { messageOf } from "./errors.ts";
import { plainLine } from "./report-core.ts";
import { recordRun } from "./run-summary.ts";
import type { RunRecorder } from "./run-summary.ts";
import { readLocalSetup } from "./local-setup.ts";
import type { ExploreCredential } from "./local-setup.ts";
import { publishLocally } from "./publish.ts";
import { checkExploreReport } from "./report.ts";
import { renderReport } from "./report-render.ts";
import { exploreJsonSchema } from "./report-shape.ts";
import type { Verdict } from "./report-shape.ts";
import type { ExploreRequest } from "./request.ts";
import { stageOtherTickets, stageTicket } from "./stage.ts";
import type { ExploreStagingDependencies } from "./stage.ts";
import { ExploreStopped } from "./stopped.ts";

export type AcceptedExploreRequest = Exclude<ExploreRequest, { kind: "refused" }>;

export type Mount = { hostPath: string; sandboxPath: string; readonly: boolean };

export type ExploreSandbox = { mounts: Mount[] };

export type ExploreAgentRequest = ClaudeSettings & {
  credential: ExploreCredential;
  jsonSchema: string;
  branch: string;
  sandbox: ExploreSandbox;
  skillsFolder: string;
  onOutputLine: (line: string) => void;
};

export type ExploreAgentAnswer = { output: string; sessionFile: string | null };

export type ExploreRunDependencies = ExploreStagingDependencies & {
  claude: (request: ExploreAgentRequest) => Promise<ExploreAgentAnswer>;
  print: (report: string) => void;
  checkout: string;
  hubFolder: string;
  home: string;
  settingsFile: string;
  localRunsFolder: string;
};

export type ExploreRun =
  | { result: "explored"; verdict: Verdict }
  | { result: "refused" | "failed"; reason: string };

type ReadyRun = {
  ticket: IssueRef;
  willPost: boolean;
  settings: ClaudeSettings;
  credential: ExploreCredential;
};

const agentFailed = (reason: string): ExploreStopped =>
  new ExploreStopped("failed", `the agent failed: ${plainLine(reason)}`);

async function ask(
  claude: ExploreRunDependencies["claude"],
  request: Omit<ExploreAgentRequest, "onOutputLine">,
): Promise<ExploreAgentAnswer> {
  let result: ClaudeResult | undefined;
  const onOutputLine = (line: string): void => {
    result = claudeResultIn(line) ?? result;
  };
  let answer: ExploreAgentAnswer;
  try {
    answer = await claude({ ...request, onOutputLine });
  } catch (error) {
    if (result?.kind === "answered") return { output: result.output, sessionFile: null };
    throw agentFailed(result?.reason ?? messageOf(error));
  }
  if (result?.kind === "failed") throw agentFailed(result.reason);
  return answer;
}

async function exploreTicket(
  { ticket, willPost, settings, credential }: ReadyRun,
  record: RunRecorder,
  dependencies: ExploreRunDependencies,
): Promise<Verdict> {
  const { github, claude, print, checkout, home, hubFolder } = dependencies;
  await stageTicket(ticket, dependencies);
  await stageOtherTickets(ticket, dependencies);
  const { output, sessionFile } = await ask(claude, {
    ...settings,
    credential,
    jsonSchema: exploreJsonSchema,
    sandbox: { mounts: [{ hostPath: hubFolder, sandboxPath: hubFolder, readonly: true }] },
    skillsFolder: hubFolder,
    branch: `sandcastle-explore/issue-${ticket.number}`,
  });
  record.session({ iterations: sessionFile ? [{ sessionFilePath: sessionFile }] : [] });
  const checked = checkExploreReport(output, { checkout, home });
  if (checked.kind === "invalid") {
    throw new ExploreStopped("failed", `invalid report: ${checked.errors.join("; ")}`);
  }
  const { report } = checked;
  print(
    [
      `\n===== REPORT (issue #${ticket.number}) =====\n`,
      renderReport(report),
      "\n======================================\n",
    ].join("\n"),
  );
  if (willPost) await publishLocally(ticket, report, github);
  return report.verdict.value;
}

export async function runExplore(
  request: AcceptedExploreRequest,
  dependencies: ExploreRunDependencies,
): Promise<ExploreRun> {
  const setup = readLocalSetup(dependencies.settingsFile);
  if (setup.kind === "refused") return { result: "refused", reason: setup.reason };
  const { settings, credential } = setup;
  const { checkout, localRunsFolder } = dependencies;
  const repo = request.repo ?? (await originRepoOf(checkout));
  if (!repo) {
    const reason = `the origin of ${checkout} is not a GitHub repo: name the ticket's repo with --repo owner/name`;
    return { result: "refused", reason };
  }

  const ticket = { repo, number: request.ticket };
  const willPost = request.kind === "post";
  const record = recordRun({
    task: "explore",
    repo,
    target: { kind: "issue", number: ticket.number },
    model: settings.model,
    posted: willPost,
    dir: localRunsFolder,
  });
  const write = (exitCode: number): void => {
    const file = record.write(exitCode);
    if (file) console.error(`[explore] run summary: ${file}`);
  };
  process.once("exit", write);
  let codeIfUnexplained = 1;
  try {
    const verdict = await exploreTicket(
      { ticket, willPost, settings, credential },
      record,
      dependencies,
    );
    record.end("verdict", verdict);
    codeIfUnexplained = 0;
    return { result: "explored", verdict };
  } catch (error) {
    if (!(error instanceof ExploreStopped)) throw error;
    const { result, message: reason, posted } = error;
    record.fail(plainLine(reason), { posted });
    return { result, reason };
  } finally {
    process.off("exit", write);
    write(codeIfUnexplained);
  }
}
