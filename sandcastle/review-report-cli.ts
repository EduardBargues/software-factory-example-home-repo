import { homedir } from "node:os";
import { prepareReview, publishReview } from "./interface.ts";
import type { PreparedReview } from "./interface.ts";

const USAGE = "usage: review-report-cli.ts prepare <repo> <pr> | publish";

const [command, repo, pr] = process.argv.slice(2);
const env = (name: string): string => process.env[name] ?? "";

const writeOutputs = (outputs: Record<string, string | boolean>): void => {
  for (const [name, value] of Object.entries(outputs)) process.stdout.write(`${name}=${value}\n`);
};

if (command === "prepare" && repo && pr) {
  const preparation = await prepareReview(
    { repo, number: Number(pr) },
    { github: fetch, checkout: process.cwd() },
  );
  if (preparation.result !== "prepared") {
    console.error(`the review ${preparation.result} before its agent ran: ${preparation.reason}`);
    process.exit(1);
  }
  writeOutputs({
    review: JSON.stringify(preparation.review),
    "json-schema": preparation.jsonSchema,
  });
} else if (command === "publish") {
  const end = await publishReview(
    {
      review: JSON.parse(env("REVIEW")) as PreparedReview,
      agent:
        env("AGENT_OUTCOME") === "success"
          ? { result: "answered", answer: env("REPORT") }
          : { result: "failed", error: "its step failed" },
      runUrl: env("RUN_URL"),
    },
    { github: fetch, print: console.error, checkout: process.cwd(), home: homedir() },
  );
  writeOutputs(end);
  if (end.outcome === "failure") process.exitCode = 1;
} else {
  console.error(USAGE);
  process.exit(2);
}
