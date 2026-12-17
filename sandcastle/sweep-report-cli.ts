import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { buildSweepReport, observeSweep, sweepJsonSchema } from "./sweep-report.ts";

const USAGE = "usage: sweep-report-cli.ts schema | render <swept-path> <base-sha> <report-file>";

const git = (args: string[]): string =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 });

const [command, path, base, reportFile] = process.argv.slice(2);

if (command === "schema") {
  process.stdout.write(`${sweepJsonSchema}\n`);
} else if (command === "render" && path && base && reportFile) {
  const repoRoot = git(["rev-parse", "--show-toplevel"]).trim();
  const result = buildSweepReport(readFileSync(reportFile, "utf8"), {
    repoRoot,
    home: homedir(),
    observed: observeSweep(git, path, base),
  });
  if (!result.ok) {
    console.error(`the sweep report for ${path} is INVALID:`);
    for (const e of result.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  process.stdout.write(`${result.body}\n`);
} else {
  console.error(USAGE);
  process.exit(2);
}
