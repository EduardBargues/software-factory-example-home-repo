import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { buildExploreReport, exploreJsonSchema } from "./explore-report.ts";

const USAGE = "usage: explore-report-cli.ts schema | render <report-file> <comment-file>";

const [command, reportFile, commentFile] = process.argv.slice(2);

if (command === "schema") {
  process.stdout.write(`${exploreJsonSchema}\n`);
} else if (command === "render" && reportFile && commentFile) {
  const result = buildExploreReport(readFileSync(reportFile, "utf8"), {
    repoRoot: process.cwd(),
    home: homedir(),
  });
  if (!result.ok) {
    console.error("the explore report is INVALID:");
    for (const e of result.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  writeFileSync(commentFile, `${result.comment}\n`, "utf8");
  process.stdout.write(`${result.verdict}\n`);
} else {
  console.error(USAGE);
  process.exit(2);
}
