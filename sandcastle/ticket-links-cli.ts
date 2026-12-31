import { checkTicketLinks, closeLinkedTickets } from "./interface.ts";

const USAGE = "usage: ticket-links-cli.ts <check|close> <pr> <repo>";

const [step, pr, repo] = process.argv.slice(2);
const run = step === "check" ? checkTicketLinks : step === "close" ? closeLinkedTickets : undefined;

if (!run || !repo || !Number(pr)) {
  console.error(USAGE);
  process.exit(2);
}

const outcome = await run({ repo, number: Number(pr) }, { github: fetch });
console.log(JSON.stringify(outcome));
if (outcome.result === "blocked") console.log(`::error::${outcome.reason}`);
const passed = step === "check" ? outcome.result === "passed" : outcome.result !== "failed";
if (!passed) process.exit(1);
