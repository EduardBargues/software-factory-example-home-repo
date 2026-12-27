import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gh } from "./gh.ts";
import { plainLine } from "./report-core.ts";
import { stageRetro, viewPr } from "./retro-stage.ts";
import { checkRetroReport, fileRetroReport, retroJsonSchema } from "./interface.ts";
import type { CheckedRetroReport, RetroOrigin } from "./interface.ts";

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
  const origin = stageRetro(gh, viewPr(gh, pr, repo), {
    stageDir: join(".factory", "retro"),
    logsDir: join(".sandcastle", "logs"),
  });
  writeFileSync(originFile, `${JSON.stringify(origin)}\n`, "utf8");
} else if (command === "post" && args.length === 2) {
  const [reportFile, originFile] = args as [string, string];
  const origin = JSON.parse(readFileSync(originFile, "utf8")) as RetroOrigin;
  const result = validated(reportFile, origin.repo);
  const { runEnd, ...filing } = await fileRetroReport(
    { origin, summary: result.summary, ranked: result.proposals },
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
