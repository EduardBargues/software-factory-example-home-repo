import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { plainLine } from "./report-core.ts";
import { checkRetroReport, fileRetroReport, retroJsonSchema, stageRetro } from "./interface.ts";
import type { CheckedRetroReport, StagedRetroCycle } from "./interface.ts";

const USAGE =
  "usage: retro-report-cli.ts schema | stage <pr> <repo> <origin-file> | post <report-file> <origin-file>";

const writeOutputs = (outputs: Record<string, string | boolean>): void => {
  for (const [name, value] of Object.entries(outputs)) process.stdout.write(`${name}=${value}\n`);
};

const [command, ...args] = process.argv.slice(2);

function validated(
  reportFile: string,
  repo: string,
): Extract<CheckedRetroReport, { kind: "valid" }> {
  const result = checkRetroReport(
    { output: readFileSync(reportFile, "utf8"), repo },
    { checkout: process.cwd(), home: homedir() },
  );
  if (result.kind === "invalid") {
    console.error("the retro report is INVALID:");
    for (const e of result.errors) console.error(`  - ${e}`);
    writeOutputs({
      outcome: "failure",
      detail: plainLine(`invalid report: ${result.errors.join("; ")}`),
      posted: false,
    });
    process.exit(1);
  }
  return result;
}

if (command === "schema") {
  process.stdout.write(`${retroJsonSchema}\n`);
} else if (command === "stage" && args.length === 3) {
  const [pr, repo, originFile] = args as [string, string, string];
  const staging = await stageRetro(
    { repo, pr: Number(pr), willPost: true },
    {
      github: fetch,
      stagedFilesFolder: join(".factory", "retro"),
      localRunsFolder: join(".sandcastle", "logs"),
    },
  );
  if (staging.kind !== "staged") {
    console.error(`the retro stopped before its agent ran: ${staging.reason}`);
    process.exit(1);
  }
  writeFileSync(originFile, `${JSON.stringify(staging.cycle)}\n`, "utf8");
} else if (command === "post" && args.length === 2) {
  const [reportFile, originFile] = args as [string, string];
  const cycle = JSON.parse(readFileSync(originFile, "utf8")) as StagedRetroCycle;
  const result = validated(reportFile, cycle.repo);
  const { runEnd, ...filing } = await fileRetroReport(
    { cycle, summary: result.summary, ranked: result.proposals },
    { github: fetch },
  );
  console.error(runEnd.detail);
  writeOutputs({
    "ticket-url": filing.kind === "not-filed" ? "" : filing.ticket.url,
    outcome: runEnd.outcome,
    detail: runEnd.detail,
    posted: runEnd.posted,
  });
  if (filing.kind !== "filed") process.exitCode = 1;
} else {
  console.error(USAGE);
  process.exit(2);
}
