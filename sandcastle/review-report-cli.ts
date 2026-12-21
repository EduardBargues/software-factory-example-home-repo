import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { buildReviewReport, reviewJsonSchema } from "./review-report.ts";

const USAGE =
  "usage: review-report-cli.ts schema | render <report-file> <fixes-made:true|false> <body-file>";

const [command, reportFile, fixesMade, bodyFile] = process.argv.slice(2);

if (command === "schema") {
  process.stdout.write(`${reviewJsonSchema}\n`);
} else if (
  command === "render" &&
  reportFile &&
  bodyFile &&
  (fixesMade === "true" || fixesMade === "false")
) {
  const result = buildReviewReport(readFileSync(reportFile, "utf8"), {
    repoRoot: process.cwd(),
    home: homedir(),
    fixesMade: fixesMade === "true",
  });
  if (!result.ok) {
    console.error("the review report is INVALID:");
    for (const e of result.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  writeFileSync(bodyFile, `${result.body}\n`, "utf8");
  process.stdout.write(`${result.verdict}\n`);
} else {
  console.error(USAGE);
  process.exit(2);
}
