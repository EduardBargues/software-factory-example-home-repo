import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { gh } from "./gh.ts";
import { postRetro } from "./retro-post.ts";
import type { RetroOrigin } from "./retro-post.ts";
import { buildRetroReport, retroJsonSchema } from "./retro-report.ts";

const USAGE =
  "usage: retro-report-cli.ts schema | render <report-file> <body-file> | post <report-file> <origin-file>";

const [command, reportFile, outFile] = process.argv.slice(2);

function checked(file: string) {
  const result = buildRetroReport(readFileSync(file, "utf8"), {
    repoRoot: process.cwd(),
    home: homedir(),
  });
  if (!result.ok) {
    console.error("the retro report is INVALID:");
    for (const e of result.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  return result;
}

if (command === "schema") {
  process.stdout.write(`${retroJsonSchema}\n`);
} else if (command === "render" && reportFile && outFile) {
  const result = checked(reportFile);
  writeFileSync(outFile, `${result.body}\n`, "utf8");
  process.stdout.write(`${result.proposals.length}\n`);
} else if (command === "post" && reportFile && outFile) {
  const result = checked(reportFile);
  const origin = JSON.parse(readFileSync(outFile, "utf8")) as RetroOrigin;
  const filed = postRetro({ origin, summary: result.summary, proposals: result.proposals }, gh);
  process.stdout.write(`${filed.ticket.url}\n`);
} else {
  console.error(USAGE);
  process.exit(2);
}
