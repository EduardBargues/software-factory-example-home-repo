import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { renderSweepPrBody, sweepJsonSchema } from "./interface.ts";

const USAGE = "usage: sweep-report-cli.ts schema | render <swept-path> <base-sha> <report-file>";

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
    const { result, ...why } = rendering;
    console.error(`no PR body for the sweep of ${sweptFile}: ${result}`);
    for (const line of Object.values(why).flat()) console.error(`  - ${line}`);
    process.exitCode = 1;
  }
} else {
  console.error(USAGE);
  process.exit(2);
}
