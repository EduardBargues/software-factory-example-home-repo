import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { buildExploreReport, exploreJsonSchema } from "./explore-report.ts";
import { handOffOf } from "./hand-off.ts";

const USAGE =
  "usage: explore-report-cli.ts schema | render <report-file> <comment-file> | hand-off <report-file> <note-file>";

const [command, reportFile, outFile] = process.argv.slice(2);

if (command === "schema") {
  process.stdout.write(`${exploreJsonSchema}\n`);
} else if ((command === "render" || command === "hand-off") && reportFile && outFile) {
  const result = buildExploreReport(readFileSync(reportFile, "utf8"), {
    repoRoot: process.cwd(),
    home: homedir(),
  });
  if (!result.ok) {
    console.error("the explore report is INVALID:");
    for (const e of result.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  if (command === "render") {
    writeFileSync(outFile, `${result.comment}\n`, "utf8");
    process.stdout.write(`${result.verdict}\n`);
  } else {
    const handOff = handOffOf(result.report);
    writeFileSync(outFile, handOff ? `${handOff.note}\n` : "", "utf8");
    process.stdout.write(`${handOff?.label ?? ""}\n`);
  }
} else {
  console.error(USAGE);
  process.exit(2);
}
