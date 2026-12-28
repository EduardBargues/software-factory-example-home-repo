import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { renderSweepPrBody, sweepJsonSchema } from "./interface.ts";
import type { SweepRendering } from "./interface.ts";

const USAGE = "usage: sweep-report-cli.ts schema | render <swept-path> <base-sha> <report-file>";

function problemsOf(rendering: Exclude<SweepRendering, { result: "rendered" }>): readonly string[] {
  if (rendering.result === "invalid") return rendering.reportErrors;
  return [rendering.result === "refused" ? rendering.reason : rendering.gitError];
}

const [command, ...args] = process.argv.slice(2);

if (command === "schema") {
  process.stdout.write(`${sweepJsonSchema}\n`);
} else if (command === "render" && args.length === 3) {
  const [sweptFile, baseCommit, reportFile] = args as [string, string, string];
  const rendering = await renderSweepPrBody(
    { report: readFileSync(reportFile, "utf8"), sweptFile, baseCommit },
    { checkoutFolder: process.cwd(), homeFolder: homedir() },
  );
  if (rendering.result === "rendered") {
    process.stdout.write(`${rendering.prBody}\n`);
  } else {
    console.error(`no PR body for the sweep of ${sweptFile}: ${rendering.result}`);
    for (const problem of problemsOf(rendering)) console.error(`  - ${problem}`);
    process.exitCode = 1;
  }
} else {
  console.error(USAGE);
  process.exit(2);
}
