import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { IssueRef } from "../../adapters/github/client.ts";
import { commentsOn } from "../../adapters/github/comments.ts";
import { openBlockersOf, readIssue } from "../../adapters/github/issues.ts";
import type { Issue } from "../../adapters/github/issues.ts";
import { afterPreviousPr } from "./previous-pr.ts";
import type { Plan } from "./prs-checklist.ts";
import { ImplementStopped, reading } from "./stopped.ts";

export async function stageTicket(
  ref: IssueRef,
  {
    github,
    checkout,
    branch,
    willPost,
  }: { github: typeof fetch; checkout: string; branch: string; willPost: boolean },
): Promise<Issue & { plan: Plan | undefined }> {
  const name = `ticket #${ref.number}`;
  const refused = (reason: string) => new ImplementStopped("refused", reason);
  const ticket = await reading(name, readIssue(ref, github));
  if (!ticket) throw refused(`${name} was not found in ${ref.repo}`);
  if (ticket.isPullRequest) throw refused(`#${ref.number} is a PR, not a ticket`);
  if (!ticket.open) throw refused(`${name} is closed`);
  const blockers = await reading(`the blockers of ${name}`, openBlockersOf(ref, github));
  if (blockers.length > 0) {
    const names = blockers.map(({ repo, number }) => `${repo}#${number}`).join(", ");
    throw refused(`${name} is blocked by ${names}`);
  }
  const comments = await reading(`the comments on #${ref.number}`, commentsOn(ref, github));
  const plan = await afterPreviousPr(ref, { comments, branch, willPost }, github);
  const folder = join(checkout, ".factory");
  mkdirSync(folder, { recursive: true });
  writeFileSync(
    join(folder, "ticket.md"),
    `# Ticket #${ref.number}\n\n## Title\n${ticket.title}\n\n## Body\n${ticket.body}\n${plan ? `\n${plan.body}\n` : ""}`,
  );
  return { ...ticket, plan };
}
