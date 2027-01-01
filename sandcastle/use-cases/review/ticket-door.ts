import type { IssueRef } from "../../adapters/github/client.ts";
import { commentsOn } from "../../adapters/github/comments.ts";
import type { Comment } from "../../adapters/github/comments.ts";
import type { Door } from "./merge-decision.ts";

const UNAPPROVED: Door = { type: "one-way", approved: false };
const EXPLORE_DOOR = /^## Door\r?\n\*\*(one-way|two-way)\*\*/m;
const EXPLORE_VERDICT = /^VERDICT: (easy-call|needs-a-human|blocked)\b/m;
const NOT_APPROVED = /^\*\*Door:\*\*.*\bnot approved\b/im;

const FACTORY_BOT = "github-actions[bot]";
const TRUSTED_ASSOCIATIONS: readonly string[] = ["OWNER", "MEMBER", "COLLABORATOR"];

const isTrusted = ({ author, authorAssociation }: Comment): boolean =>
  author === FACTORY_BOT || TRUSTED_ASSOCIATIONS.includes(authorAssociation);

type ExploreReport = { door: string; verdict: string };

function exploreReportIn({ body }: Comment): ExploreReport[] {
  const door = EXPLORE_DOOR.exec(body)?.[1];
  const verdict = EXPLORE_VERDICT.exec(body)?.[1];
  return door && verdict ? [{ door, verdict }] : [];
}

export async function doorOf(
  ticket: IssueRef | null,
  body: string,
  github: typeof fetch,
): Promise<Door> {
  if (!ticket) return UNAPPROVED;
  const comments = await commentsOn(ticket, github);
  const report = comments.filter(isTrusted).flatMap(exploreReportIn).at(-1);
  if (!report) return UNAPPROVED;
  if (report.door === "two-way") return { type: "two-way" };
  return { type: "one-way", approved: report.verdict === "easy-call" && !NOT_APPROVED.test(body) };
}
