import { homedir } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import {
  checkReviewWork,
  prepareReview,
  publishReview,
  readMergeStep,
  runMergeStep,
} from "./interface.ts";
import type { CheckedReviewWork, PreparedReview } from "./interface.ts";

const USAGE =
  "usage: review-report-cli.ts prepare <repo> <pr> | check <head> | publish | merge <repo> <pr> <head> <verdict>";

const [command, ...args] = process.argv.slice(2);
const [repo, pr] = args;
const [fixes] = args;
const env = (name: string): string => process.env[name] ?? "";
const prepared = (): PreparedReview => JSON.parse(env("REVIEW"));
const checked = (): CheckedReviewWork | null => JSON.parse(env("WORK") || "null");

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
} else if (command === "check" && fixes) {
  const work = await checkReviewWork(prepared(), { checkout: process.cwd(), fixes });
  writeOutputs({ work: JSON.stringify(work) });
} else if (command === "publish") {
  const end = await publishReview(
    {
      review: prepared(),
      agent:
        env("AGENT_OUTCOME") === "success"
          ? { result: "answered", answer: env("REPORT"), work: checked() }
          : { result: "failed", error: `its step ended as "${env("AGENT_OUTCOME")}"` },
      runUrl: env("RUN_URL"),
    },
    { github: fetch, print: console.error, checkout: process.cwd(), home: homedir() },
  );
  writeOutputs(end);
  if (end.outcome === "failure") process.exitCode = 1;
} else if (command === "merge") {
  const request = await readMergeStep(args, fetch);
  if ("refused" in request) {
    console.error(request.refused);
    process.exit(1);
  }
  const end = await runMergeStep(request, {
    github: fetch,
    wait: (ms) => sleep(ms),
    print: console.error,
  });
  writeOutputs(end);
  if (end.outcome === "failure") process.exitCode = 1;
} else {
  console.error(USAGE);
  process.exit(2);
}
