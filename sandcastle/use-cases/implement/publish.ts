import { addLabels } from "../../adapters/github/issues.ts";
import { createDraftPull, openPullFrom } from "../../adapters/github/pulls.ts";
import { hasLaterPrs } from "../../adapters/github/prs-checklist.ts";
import { publishing } from "./stopped.ts";

type PullRequestText = { title: string; body: string };

type Publication = PullRequestText & {
  repo: string;
  branch: string;
  labels: string[];
  push: () => Promise<void>;
};

type Wording = { startedBy: string; brakesRanIn: string; signature: string };

export function pullRequestText(
  ticket: { number: number; title: string; body: string },
  summary: string,
  { startedBy, brakesRanIn, signature }: Wording,
): PullRequestText {
  return {
    title: `Implement #${ticket.number}: ${ticket.title}`,
    body: [
      `${hasLaterPrs(ticket.body) ? "Part of" : "Closes"} #${ticket.number} (implemented via ${startedBy}).\n`,
      `${summary.trim()}\n`,
      "---",
      `Draft — the commits went through the pre-commit brakes${brakesRanIn}. Review before marking ready.${signature}`,
    ].join("\n"),
  };
}

export async function publish(
  { repo, branch, labels, title, body, push }: Publication,
  github: typeof fetch,
): Promise<string> {
  const done: string[] = [];
  const nothingOpen = { done, pullRequest: null };
  await publishing("push the branch", nothingOpen, push);
  done.push("push the branch");
  const found = await publishing("look for an open PR", nothingOpen, () =>
    openPullFrom({ repo, branch }, github),
  );
  const pull =
    found ??
    (await publishing("open the draft PR", nothingOpen, () =>
      createDraftPull({ repo, branch, baseBranch: "main", title, body }, github),
    ));
  done.push(`${found ? "reuse" : "open"} the draft PR ${pull.url}`);
  await publishing("start review", { done, pullRequest: pull.url }, () =>
    addLabels({ repo, number: pull.number }, labels, github),
  );
  return pull.url;
}
