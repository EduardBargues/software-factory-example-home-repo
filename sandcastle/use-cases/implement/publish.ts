import type { IssueRef } from "../../adapters/github/client.ts";
import { commentOn, rewriteComment } from "../../adapters/github/comments.ts";
import { addLabels, removeLabel } from "../../adapters/github/issues.ts";
import { createDraftPull, openPullFrom } from "../../adapters/github/pulls.ts";
import { ticketLabel } from "../../adapters/github/ticket-labels.ts";
import type { TicketLink } from "../../adapters/github/ticket-labels.ts";
import { linkedToPlan, withPlan } from "./plan-from-pr.ts";
import { hasLaterPrs } from "./prs-checklist.ts";
import type { Plan } from "./prs-checklist.ts";
import { publishing } from "./stopped.ts";

type PullRequestText = { title: string; body: string; ticketLabel: string; staleLabel: string };

type Publication = PullRequestText & {
  repo: string;
  branch: string;
  labels: string[];
  push: () => Promise<void>;
};

type Wording = { startedBy: string; brakesRanIn: string; signature: string };

export function pullRequestText(
  ticket: { number: number; title: string; plan: Partial<Plan> | undefined },
  summary: string,
  { startedBy, brakesRanIn, signature }: Wording,
): PullRequestText {
  const later = hasLaterPrs(ticket.plan?.body);
  const [link, other]: [TicketLink, TicketLink] = later
    ? ["part-of-ticket", "closes-ticket"]
    : ["closes-ticket", "part-of-ticket"];
  return {
    title: `Implement #${ticket.number}: ${ticket.title}`,
    ticketLabel: ticketLabel(link, ticket.number),
    staleLabel: ticketLabel(other, ticket.number),
    body: [
      `${later ? "Part of" : "Finishes"} #${ticket.number} (implemented via ${startedBy}).
`,
      `${linkedToPlan(summary, ticket.plan?.url)}
`,
      "---",
      `Draft — the commits went through the pre-commit brakes${brakesRanIn}. Review before marking ready.${signature}`,
    ].join("\n"),
  };
}

export async function writePlan(
  ticket: IssueRef,
  { plan, summary }: { plan: Plan | undefined; summary: string },
  github: typeof fetch,
): Promise<Plan | undefined> {
  const body = withPlan(plan?.body, summary);
  if (body === undefined || body === plan?.body) return plan;
  const written = await publishing("write the plan", { done: [], pullRequest: null }, () =>
    plan
      ? rewriteComment(ticket.repo, plan.id, body, github).then(() => plan)
      : commentOn(ticket, body, github),
  );
  return { ...written, body };
}

export async function publish(
  { repo, branch, labels, ticketLabel: linked, staleLabel, title, body, push }: Publication,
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
  await publishing("start review", { done, pullRequest: pull.url }, async () => {
    await removeLabel({ repo, number: pull.number }, staleLabel, github);
    await addLabels({ repo, number: pull.number }, [linked, ...labels], github);
  });
  return pull.url;
}
