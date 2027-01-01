import type { IssueRef } from "../../adapters/github/client.ts";
import { commentsOn } from "../../adapters/github/comments.ts";
import type { Comment } from "../../adapters/github/comments.ts";
import type { BlastRadius, Door } from "./merge-decision.ts";

const UNAPPROVED: Door = { type: "one-way", approved: false };
const EXPLORE_BLAST_RADIUS = /^## Blast radius\r?\n\*\*(small|medium|large)\*\*/m;
const EXPLORE_DOOR = /^## Door\r?\n\*\*(one-way|two-way)\*\*/m;
const EXPLORE_VERDICT = /^VERDICT: (easy-call|needs-a-human|blocked)\b/m;
const NOT_APPROVED = /^\*\*Door:\*\*.*\bnot approved\b/im;
const BLAST_RADII: readonly BlastRadius[] = ["small", "medium", "large"];

const FACTORY_BOT = "github-actions[bot]";
const TRUSTED_ASSOCIATIONS: readonly string[] = ["OWNER", "MEMBER", "COLLABORATOR"];

const isTrusted = ({ author, authorAssociation }: Comment): boolean =>
  author === FACTORY_BOT || TRUSTED_ASSOCIATIONS.includes(authorAssociation);

type ExploreReport = { door: string; verdict: string; blastRadius: BlastRadius };

export type Exploration = { door: Door; blastRadius: BlastRadius };

const UNEXPLORED: Exploration = { door: UNAPPROVED, blastRadius: null };

function blastRadiusIn(body: string): BlastRadius {
  const level = EXPLORE_BLAST_RADIUS.exec(body)?.[1];
  return BLAST_RADII.find((known) => known === level) ?? null;
}

function exploreReportIn({ body }: Comment): ExploreReport[] {
  const door = EXPLORE_DOOR.exec(body)?.[1];
  const verdict = EXPLORE_VERDICT.exec(body)?.[1];
  return door && verdict ? [{ door, verdict, blastRadius: blastRadiusIn(body) }] : [];
}

export async function explorationOf(
  ticket: IssueRef | null,
  body: string,
  github: typeof fetch,
): Promise<Exploration> {
  if (!ticket) return UNEXPLORED;
  const comments = await commentsOn(ticket, github);
  const report = comments.filter(isTrusted).flatMap(exploreReportIn).at(-1);
  if (!report) return UNEXPLORED;
  const { blastRadius } = report;
  if (report.door === "two-way") return { door: { type: "two-way" }, blastRadius };
  const approved = report.verdict === "easy-call" && !NOT_APPROVED.test(body);
  return { door: { type: "one-way", approved }, blastRadius };
}
