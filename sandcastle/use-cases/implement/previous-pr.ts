import type { IssueRef } from "../../adapters/github/client.ts";
import { commentOn, rewriteComment } from "../../adapters/github/comments.ts";
import type { Comment } from "../../adapters/github/comments.ts";
import { removeLabel } from "../../adapters/github/issues.ts";
import { lastClosedPullFrom } from "../../adapters/github/pulls.ts";
import { hasTicked, planIn, prsLeftIn, prsSectionOf, tickNextPr } from "./prs-checklist.ts";
import type { Plan } from "./prs-checklist.ts";
import { ImplementStopped, publishing, reading } from "./stopped.ts";

const NOTHING_DONE = { done: [], pullRequest: null };

const IMPLEMENT = "agent:implement";

export async function afterPreviousPr(
  ticket: IssueRef,
  { comments, branch, willPost }: { comments: Comment[]; branch: string; willPost: boolean },
  github: typeof fetch,
): Promise<Plan | undefined> {
  const plan = planIn(comments);
  const section = plan && prsSectionOf(plan.body);
  if (!plan || section === undefined || prsLeftIn(section) === 0) return plan;
  const pull = await reading(
    `the closed PRs of ${branch}`,
    lastClosedPullFrom({ repo: ticket.repo, branch }, github),
  );
  if (!pull || hasTicked(section, pull.number)) return plan;
  if (pull.merged) {
    const ticked = { ...plan, body: tickNextPr(plan.body, pull.number) };
    if (willPost) {
      await publishing("tick the plan", NOTHING_DONE, () =>
        rewriteComment(ticket.repo, plan.id, ticked.body, github),
      );
    }
    return ticked;
  }
  if (prsLeftIn(section) === 1) return plan;
  const stop = `PR #${pull.number} was closed without merging, so this ticket's next PR waits for a human: rebuild it, or edit the plan, then add \`${IMPLEMENT}\` again.`;
  if (comments.some((comment) => comment.body === stop)) return plan;
  if (willPost) {
    await publishing(`remove ${IMPLEMENT}`, NOTHING_DONE, () =>
      removeLabel(ticket, IMPLEMENT, github),
    );
    const removed = { done: [`removed ${IMPLEMENT}`], pullRequest: null };
    await publishing("say the ticket waits for a human", removed, () =>
      commentOn(ticket, stop, github),
    );
  }
  throw new ImplementStopped("refused", stop, {
    published: { posted: willPost, pullRequest: null },
  });
}
