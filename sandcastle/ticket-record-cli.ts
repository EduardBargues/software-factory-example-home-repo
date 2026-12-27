import { recordTicket } from "./interface.ts";

const USAGE = "usage: ticket-record-cli.ts <pr> <repo>";

const [pr, repo] = process.argv.slice(2);

if (!repo || !Number(pr)) {
  console.error(USAGE);
  process.exit(2);
}

const recording = await recordTicket({ repo, number: Number(pr) }, { github: fetch });
console.log(JSON.stringify(recording));
if (recording.result === "refused" || recording.result === "failed") process.exit(1);
