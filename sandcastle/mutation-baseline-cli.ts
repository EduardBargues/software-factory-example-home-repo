import { raiseMutationBaseline } from "./interface.ts";

const USAGE = "usage: mutation-baseline-cli.ts <pr> <repo>";

const [pr, repo] = process.argv.slice(2);

if (!repo || !Number(pr)) {
  console.error(USAGE);
  process.exit(2);
}

const raised = await raiseMutationBaseline({ repo, number: Number(pr) }, { github: fetch });
console.log(JSON.stringify(raised));
if (raised.result === "failed" || raised.result === "refused") process.exit(1);
