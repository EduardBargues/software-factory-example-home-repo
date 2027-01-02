import { readFileSync } from "node:fs";
import { commitAt, pushTo, uncommittedFiles } from "../../adapters/git/git.ts";
import { commentsOn } from "../../adapters/github/comments.ts";
import { readIssue } from "../../adapters/github/issues.ts";
import { messageOf } from "./errors.ts";
import { leakErrors, plainLine } from "./report-core.ts";
import { planIn } from "./prs-checklist.ts";
import { publish, pullRequestText, writePlan } from "./publish.ts";
import type { AcceptedImplementStep } from "./step-request.ts";
import { ImplementStopped, reading } from "./stopped.ts";
import { leftUncommitted, refuseUnpublishable } from "./work.ts";

export type ImplementStepDependencies = {
  github: typeof fetch;
  print: (line: string) => void;
  checkout: string;
  home: string;
};

type Outputs = Record<string, string | boolean>;

export type ImplementStepEnd = { result: "done" | "failed"; outputs: Outputs };

type Step<Kind> = Extract<AcceptedImplementStep, { kind: Kind }>;

const WORDING = { startedBy: "an agent:implement run", brakesRanIn: "", signature: "" };

async function check({ base, head: named }: Step<"check">, checkout: string): Promise<Outputs> {
  const files = await reading("the agent's changes", uncommittedFiles(checkout));
  if (files.length > 0) throw leftUncommitted(`the checkout (${files.join(", ")})`);
  const head = await reading("the agent's commits", commitAt(checkout, named));
  await refuseUnpublishable(checkout, { base, head });
  return { head };
}

function summaryIn(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch (error) {
    const publicReason = "can't read the agent's summary";
    throw new ImplementStopped("failed", `${publicReason}: ${messageOf(error)}`, { publicReason });
  }
}

async function publishStep(
  { ticket, repo, head, ticketTitle, summaryFile }: Step<"publish">,
  { github, checkout }: ImplementStepDependencies,
): Promise<Outputs> {
  const branch = `agent/implement/issue-${ticket}`;
  const name = `ticket #${ticket}`;
  const ref = { repo, number: ticket };
  const found = await reading(name, readIssue(ref, github));
  if (!found) throw new ImplementStopped("failed", `${name} was not found in ${repo}`);
  const summary = summaryIn(summaryFile);
  const comments = await reading(`the comments on #${ticket}`, commentsOn(ref, github));
  const plan = await writePlan(ref, { plan: planIn(comments), summary }, github);
  const text = pullRequestText({ number: ticket, title: ticketTitle, plan }, summary, WORDING);
  const url = await publish(
    {
      ...text,
      repo,
      branch,
      labels: ["agent:review"],
      push: () => pushTo(checkout, branch, head, `https://github.com/${repo}.git`),
    },
    github,
  );
  return { outcome: "pr-opened", detail: url, posted: true, note: `Opened a draft PR: ${url}` };
}

const noteOn = ({ publicReason, published: { pullRequest } }: ImplementStopped): string =>
  pullRequest
    ? `Opened a draft PR: ${pullRequest}. Its review did not start: add the \`agent:review\` label by hand.`
    : `_The implement run did not open a PR: ${plainLine(publicReason)}. See this run's Actions logs._`;

export async function runImplementStep(
  step: AcceptedImplementStep,
  dependencies: ImplementStepDependencies,
): Promise<ImplementStepEnd> {
  const { checkout, home, print } = dependencies;
  try {
    const outputs =
      step.kind === "check" ? await check(step, checkout) : await publishStep(step, dependencies);
    return { result: "done", outputs };
  } catch (error) {
    if (!(error instanceof ImplementStopped)) throw error;
    const reason = plainLine(error.message);
    print(reason);
    const isUnsafe = leakErrors(reason, { repoRoot: checkout, home }).length > 0;
    const detail = isUnsafe ? "the implement run failed: see the run log" : reason;
    const { posted } = error.published;
    return {
      result: "failed",
      outputs: { outcome: "failure", detail, posted, note: noteOn(error) },
    };
  }
}
