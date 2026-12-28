import { existsSync, readFileSync } from "node:fs";
import { checkTestGaps } from "./interface.ts";

const USAGE = "usage: check-test-gaps-cli.ts <pr> <repo> <commit> <grading file>";

const [pr, repo, commit, file] = process.argv.slice(2);

if (!repo || !commit || !file || !Number(pr)) {
  console.error(USAGE);
  process.exit(2);
}

const grading = existsSync(file) ? readFileSync(file, "utf8") : null;
const checked = await checkTestGaps(
  { repo, number: Number(pr), commit, grading },
  { github: fetch },
);
console.log(JSON.stringify(checked));
if (checked.result !== "passed") process.exit(1);
