import type { IssueRef } from "../../adapters/github/client.ts";
import { commentOn, commentsOn } from "../../adapters/github/comments.ts";
import { removeLabel, rewriteIssue } from "../../adapters/github/issues.ts";
import { lastClosedPullFrom } from "../../adapters/github/pulls.ts";
import { hasTicked, prsLeftIn, prsSectionOf, tickNextPr } from "./prs-checklist.ts";
import { ImplementStopped, publishing, reading } from "./stopped.ts";

const NOTHING_DONE = { done: [], pullRequest: null };

const IMPLEMENT = "agent:implement";

export async function afterPreviousPr(
  ticket: IssueRef,
  { body, branch, willPost }: { body: string; branch: string; willPost: boolean },
  github: typeof fetch,
): Promise<string> {
  const section = prsSectionOf(body);
  if (section === undefined || prsLeftIn(section) === 0) return body;
  const pull = await reading(
    `the closed PRs of ${branch}`,
    lastClosedPullFrom({ repo: ticket.repo, branch }, github),
  );
  if (!pull || hasTicked(section, pull.number)) return body;
  if (pull.merged) {
    const ticked = tickNextPr(body, pull.number);
    if (willPost) {
      await publishing("tick the PRs checklist", NOTHING_DONE, () =>
        rewriteIssue(ticket, ticked, github),
      );
    }
    return ticked;
  }
  if (prsLeftIn(section) === 1) return body;
  const stop = `PR #${pull.number} was closed without merging, so this ticket's next PR waits for a human: rebuild it, or edit the PRs checklist, then add \`${IMPLEMENT}\` again.`;
  const told = await reading(`the comments on #${ticket.number}`, commentsOn(ticket, github));
  if (told.some((comment) => comment.body === stop)) return body;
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
