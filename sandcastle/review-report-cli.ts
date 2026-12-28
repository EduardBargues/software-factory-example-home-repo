import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { readTestGrading } from "./interface.ts";
import { buildReviewReport, reviewJsonSchema } from "./review-report.ts";

const USAGE =
  "usage: review-report-cli.ts schema | render <report-file> <fixes-made:true|false> <body-file> <repo> <commit>";

const [command, reportFile, fixesMade, bodyFile, repo, commit] = process.argv.slice(2);

if (command === "schema") {
  process.stdout.write(`${reviewJsonSchema}\n`);
} else if (
  command === "render" &&
  reportFile &&
  bodyFile &&
  repo &&
  commit &&
  (fixesMade === "true" || fixesMade === "false")
) {
  const grading = await readTestGrading({ repo, commit }, { github: fetch });
  const result = buildReviewReport(readFileSync(reportFile, "utf8"), {
    repoRoot: process.cwd(),
    home: homedir(),
    fixesMade: fixesMade === "true",
    grading,
  });
  if (!result.ok) {
    console.error("the review report is INVALID:");
    for (const e of result.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  writeFileSync(bodyFile, `${result.body}\n`, "utf8");
  process.stdout.write(`verdict=${result.verdict}\ngrading=${result.grading.result}\n`);
} else {
  console.error(USAGE);
  process.exit(2);
}
