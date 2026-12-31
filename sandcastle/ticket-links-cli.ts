import { checkTicketLinks, closeLinkedTickets } from "./interface.ts";

const USAGE = "usage: ticket-links-cli.ts <check|close> <pr> <repo>";

const STEPS = {
  check: { run: checkTicketLinks, passes: (result: string) => result === "passed" },
  close: { run: closeLinkedTickets, passes: (result: string) => result !== "failed" },
};

const [step = "", pr, repo] = process.argv.slice(2);
const chosen = Object.hasOwn(STEPS, step) ? STEPS[step as keyof typeof STEPS] : undefined;

if (!chosen || !repo || !Number(pr)) {
  console.error(USAGE);
  process.exit(2);
}

const outcome = await chosen.run({ repo, number: Number(pr) }, { github: fetch });
console.log(JSON.stringify(outcome));
if (!chosen.passes(outcome.result)) {
  const why = "reason" in outcome ? outcome.reason : "error" in outcome ? outcome.error : "";
  console.log(`::error::${why}`);
  process.exit(1);
}
