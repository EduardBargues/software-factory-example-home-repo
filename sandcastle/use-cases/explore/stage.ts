import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { IssueRef } from "../../adapters/github/client.ts";
import { issuesOf, openBlockersOf, parentOf, readIssue } from "../../adapters/github/issues.ts";
import { ExploreStopped, reading } from "./stopped.ts";
import { recentSince, renderTicketIndex } from "./ticket-index.ts";

export type ExploreStagingDependencies = {
  github: typeof fetch;
  now: () => Date;
  stagedFilesFolder: string;
};

function stageFile(folder: string, name: string, text: string): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, name), text);
}

export async function stageTicket(
  ref: IssueRef,
  { github, stagedFilesFolder }: ExploreStagingDependencies,
): Promise<void> {
  const name = `ticket #${ref.number}`;
  const ticket = await reading(name, readIssue(ref, github));
  if (!ticket) throw new ExploreStopped("refused", `${name} was not found in ${ref.repo}`);
  if (ticket.isPullRequest) {
    throw new ExploreStopped("refused", `#${ref.number} is a PR, not a ticket`);
  }
  if (!ticket.open) throw new ExploreStopped("refused", `${name} is closed`);
  const blockers = await reading(`the blockers of ${name}`, openBlockersOf(ref, github));
  if (blockers.length) {
    const names = blockers.map(({ repo, number }) => `${repo}#${number}`).join(", ");
    throw new ExploreStopped("refused", `${name} is blocked by ${names}`);
  }
  stageFile(
    stagedFilesFolder,
    "ticket.md",
    `# Ticket #${ref.number}\n\n## Title\n${ticket.title}\n\n## Body\n${ticket.body}\n`,
  );
}

async function parentsOf(ticket: IssueRef, github: typeof fetch): Promise<IssueRef[]> {
  // Stryker disable next-line ArrayDeclaration: a made-up parent names no ticket of this repo, so it leaves none out
  const parents: IssueRef[] = [];
  try {
    for (
      let parent = await parentOf(ticket, github);
      parent;
      parent = await parentOf(parent, github)
    ) {
      parents.push(parent);
    }
  } catch {
    // Stryker disable next-line ArrayDeclaration: a made-up parent names no ticket of this repo, so it leaves none out
    return [];
  }
  return parents;
}

export async function stageOtherTickets(
  { repo, number }: IssueRef,
  { github, now, stagedFilesFolder }: ExploreStagingDependencies,
): Promise<void> {
  const closedSince = recentSince(now());
  const tickets = await reading("the other tickets", issuesOf(repo, { closedSince }, github));
  const parents = await parentsOf({ repo, number }, github);
  const leftOut = new Set([number, ...parents.filter((p) => p.repo === repo).map((p) => p.number)]);
  const others = tickets.filter((ticket) => !leftOut.has(ticket.number));
  stageFile(stagedFilesFolder, "tickets.md", renderTicketIndex(others, closedSince));
}
