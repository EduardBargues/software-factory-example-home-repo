import { commentOn } from "../../adapters/github/comments.ts";
import { addLabels, readIssue, removeLabel, rewriteIssue } from "../../adapters/github/issues.ts";
import type { PullRef } from "../../adapters/github/pulls.ts";
import { readPull } from "../../adapters/github/pulls.ts";
import { hasTicked, prsLeftIn, prsSectionOf, tickNextPr } from "./prs-checklist.ts";
import { TICKET_IN_BRANCH } from "./stage.ts";

const IMPLEMENT = "agent:implement";

export async function wasLastPrAfterClosing(pr: PullRef, github: typeof fetch): Promise<boolean> {
  const pull = await readPull(pr, github);
  if (!pull) throw new Error(`${pr.repo} has no PR #${pr.number}`);
  const named = TICKET_IN_BRANCH.exec(pull.branch)?.[1];
  if (!named) return true;
  const ticket = { repo: pr.repo, number: Number(named) };
  const found = await readIssue(ticket, github);
  if (!found) throw new Error(`${pr.repo} has no ticket #${named}, which PR #${pr.number} names`);
  const section = prsSectionOf(found.body);
  if (section === undefined) return true;
  const left = prsLeftIn(section);
  if (hasTicked(section, pr.number)) return left === 0;
  if (left === 0) return true;
  if (!pull.merged) {
    if (left === 1) return true;
    const stop = `PR #${pr.number} was closed without merging, so this ticket's next PR waits for a human: rebuild it, or edit the PRs checklist, then remove and add \`${IMPLEMENT}\` again.`;
    await commentOn(ticket, stop, github);
    return false;
  }
  await rewriteIssue(ticket, tickNextPr(found.body, pr.number), github);
  if (left === 1) return true;
  await removeLabel(ticket, IMPLEMENT, github);
  await addLabels(ticket, [IMPLEMENT], github);
  return false;
}
