import { commentOn, commentsOn, rewriteComment } from "../../adapters/github/comments.ts";
import { addLabels, readIssue, removeLabel } from "../../adapters/github/issues.ts";
import type { Pull, PullRef } from "../../adapters/github/pulls.ts";
import { readPull } from "../../adapters/github/pulls.ts";
import {
  firstTickedPr,
  hasTicked,
  planIn,
  prsLeftIn,
  prsSectionOf,
  tickNextPr,
} from "./prs-checklist.ts";
import { TICKET_IN_BRANCH } from "./stopping.ts";

const IMPLEMENT = "agent:implement";

export type Closing = { last: boolean; base: string };

type Closed = { last: boolean; section?: string | undefined };

const PARENT = "HEAD^";

async function scoringBase(pr: PullRef, section: string | undefined, github: typeof fetch) {
  const first = firstTickedPr(section);
  if (first === undefined || first === pr.number) return PARENT;
  const pull = await readPull({ repo: pr.repo, number: first }, github);
  return pull?.merged && pull.mergeCommit ? `${pull.mergeCommit}^` : PARENT;
}

export async function closeTicketPr(pr: PullRef, github: typeof fetch): Promise<Closing> {
  const pull = await readPull(pr, github);
  if (!pull) throw new Error(`${pr.repo} has no PR #${pr.number}`);
  const { last, section } = await updateTicket(pr, pull, github);
  const base = last && pull.merged ? await scoringBase(pr, section, github) : PARENT;
  return { last, base };
}

async function updateTicket(pr: PullRef, pull: Pull, github: typeof fetch): Promise<Closed> {
  const named = TICKET_IN_BRANCH.exec(pull.branch)?.[1];
  if (!named) return { last: true };
  const ticket = { repo: pr.repo, number: Number(named) };
  const found = await readIssue(ticket, github);
  if (!found) throw new Error(`${pr.repo} has no ticket #${named}, which PR #${pr.number} names`);
  const plan = planIn(await commentsOn(ticket, github));
  const section = plan && prsSectionOf(plan.body);
  if (!plan || section === undefined) return { last: true };
  const left = prsLeftIn(section);
  if (hasTicked(section, pr.number)) return { last: left === 0, section };
  if (left === 0) return { last: true, section };
  if (!pull.merged) {
    if (left === 1) return { last: true, section };
    const stop = `PR #${pr.number} was closed without merging, so this ticket's next PR waits for a human: rebuild it, or edit the plan, then remove and add \`${IMPLEMENT}\` again.`;
    await commentOn(ticket, stop, github);
    return { last: false, section };
  }
  const ticked = tickNextPr(plan.body, pr.number);
  await rewriteComment(ticket.repo, plan.id, ticked, github);
  if (left === 1) return { last: true, section: prsSectionOf(ticked) };
  await removeLabel(ticket, IMPLEMENT, github);
  await addLabels(ticket, [IMPLEMENT], github);
  return { last: false, section };
}
