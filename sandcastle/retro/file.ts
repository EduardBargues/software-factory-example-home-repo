import { createIssue } from "../adapters/github.ts";
import { renderRetroTicket } from "../retro-post.ts";
import type { Filing, FilingDependencies, FilingRequest } from "./interface.ts";

export async function fileReport(
  { origin, summary }: FilingRequest,
  { github }: FilingDependencies,
): Promise<Filing> {
  const ticket = renderRetroTicket({ origin, summary, ranked: [] }, []);
  const creation = await createIssue(ticket, github);
  if (creation.kind === "created") return { kind: "filed", ticket: creation.issue };
  const maybePosted = creation.kind === "maybe-created" ? ticket.title : null;
  return { kind: "not-filed", maybePosted, reason: creation.reason };
}
