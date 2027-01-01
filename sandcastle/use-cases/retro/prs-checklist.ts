import type { Comment } from "../../adapters/github/comments.ts";

const PRS_SECTION = /(?<=^## PRs[ \t\r]*$)[\s\S]*?(?=^## |(?![\s\S]))/m;
const UNCHECKED_ITEM = /^- \[ \] (.*?)[ \t\r]*$/m;

const PLAN_MARKER = "<!-- factory:plan -->";

const TRUSTED_ASSOCIATIONS = ["OWNER", "MEMBER", "COLLABORATOR"];

export const planIn = (comments: Comment[]): Comment | undefined =>
  comments.find(
    ({ body, authorAssociation }) =>
      body.startsWith(PLAN_MARKER) && TRUSTED_ASSOCIATIONS.includes(authorAssociation),
  );

export const prsSectionOf = (plan: string): string | undefined => PRS_SECTION.exec(plan)?.[0];

export function prsLeftIn(section: string): number {
  return section.match(new RegExp(UNCHECKED_ITEM, "gm"))?.length ?? 0;
}

const TICKED_ITEM = /^- \[x\] .*\(#(\d+)\)[ \t\r]*$/m;

export function firstTickedPr(section: string | undefined): number | undefined {
  const tag = section?.match(TICKED_ITEM)?.[1];
  return tag ? Number(tag) : undefined;
}

export const hasTicked = (section: string, pr: number): boolean => section.includes(`(#${pr})`);

export function tickNextPr(plan: string, pr: number): string {
  return plan.replace(PRS_SECTION, (section) =>
    section.replace(UNCHECKED_ITEM, (_, item: string) => `- [x] ${item} (#${pr})`),
  );
}
