import { commentOn } from "../../adapters/github/comments.ts";
import { addLabels, readIssue, removeLabel, rewriteIssue } from "../../adapters/github/issues.ts";
import type { PullRef } from "../../adapters/github/pulls.ts";
import { readPull } from "../../adapters/github/pulls.ts";
import { firstTickedPr, hasTicked, prsLeftIn, prsSectionOf, tickNextPr } from "./prs-checklist.ts";
import { TICKET_IN_BRANCH } from "./stage.ts";

const IMPLEMENT = "agent:implement";

export type Closing = { last: boolean; base: string };

const PARENT = "HEAD^";

async function scoringBase(repo: string, section: string, github: typeof fetch): Promise<string> {
  const first = firstTickedPr(section);
  if (first === undefined) return PARENT;
  const pull = await readPull({ repo, number: first }, github);
  return pull?.mergeCommit ? `${pull.mergeCommit}^` : PARENT;
}

export async function closeTicketPr(pr: PullRef, github: typeof fetch): Promise<Closing> {
  const pull = await readPull(pr, github);
  if (!pull) throw new Error(`${pr.repo} has no PR #${pr.number}`);
  const named = TICKET_IN_BRANCH.exec(pull.branch)?.[1];
  const ended = { last: true, base: PARENT };
  if (!named) return ended;
  const ticket = { repo: pr.repo, number: Number(named) };
  const found = await readIssue(ticket, github);
  if (!found) throw new Error(`${pr.repo} has no ticket #${named}, which PR #${pr.number} names`);
  const section = prsSectionOf(found.body);
  if (section === undefined) return ended;
  const left = prsLeftIn(section);
  const last = async (body: string): Promise<Closing> => ({
    last: true,
    base: pull.merged ? await scoringBase(pr.repo, prsSectionOf(body) ?? "", github) : PARENT,
  });
  if (hasTicked(section, pr.number))
    return left === 0 ? last(found.body) : { ...ended, last: false };
  if (left === 0) return last(found.body);
  if (!pull.merged) {
    if (left === 1) return ended;
    const stop = `PR #${pr.number} was closed without merging, so this ticket's next PR waits for a human: rebuild it, or edit the PRs checklist, then remove and add \`${IMPLEMENT}\` again.`;
    await commentOn(ticket, stop, github);
    return { ...ended, last: false };
  }
  const ticked = tickNextPr(found.body, pr.number);
  await rewriteIssue(ticket, ticked, github);
  if (left === 1) return last(ticked);
  await removeLabel(ticket, IMPLEMENT, github);
  await addLabels(ticket, [IMPLEMENT], github);
  return { ...ended, last: false };
}
