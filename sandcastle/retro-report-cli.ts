import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { buildRetroReport, retroJsonSchema } from "./retro-report.ts";

const USAGE = "usage: retro-report-cli.ts schema | render <report-file> <body-file>";

const [command, reportFile, bodyFile] = process.argv.slice(2);

if (command === "schema") {
  process.stdout.write(`${retroJsonSchema}\n`);
} else if (command === "render" && reportFile && bodyFile) {
  const result = buildRetroReport(readFileSync(reportFile, "utf8"), {
    repoRoot: process.cwd(),
    home: homedir(),
  });
  if (!result.ok) {
    console.error("the retro report is INVALID:");
    for (const e of result.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  writeFileSync(bodyFile, `${result.body}\n`, "utf8");
  process.stdout.write(`${result.proposals.length}\n`);
} else {
  console.error(USAGE);
  process.exit(2);
}
