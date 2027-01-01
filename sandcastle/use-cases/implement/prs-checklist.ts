import type { Comment } from "../../adapters/github/comments.ts";

export const PRS_SECTION = /(?<=^## PRs[ \t\r]*$)[\s\S]*?(?=^## |(?![\s\S]))/m;
const UNCHECKED_ITEM = /^- \[ \] (.*?)[ \t\r]*$/m;
export const UNCHECKED_ITEMS = new RegExp(UNCHECKED_ITEM, "gm");

export const PLAN_MARKER = "<!-- factory:plan -->";

const TRUSTED_ASSOCIATIONS = ["OWNER", "MEMBER", "COLLABORATOR"];

export type Plan = { id: number; url: string; body: string };

export const planIn = (comments: Comment[]): Plan | undefined =>
  comments.find(
    ({ body, authorAssociation }) =>
      body.startsWith(PLAN_MARKER) && TRUSTED_ASSOCIATIONS.includes(authorAssociation),
  );

export const prsSectionOf = (plan: string): string | undefined => PRS_SECTION.exec(plan)?.[0];

export function prsLeftIn(section: string): number {
  return section.match(UNCHECKED_ITEMS)?.length ?? 0;
}

export function hasLaterPrs(plan: string | undefined): boolean {
  const section = plan === undefined ? undefined : prsSectionOf(plan);
  return section !== undefined && prsLeftIn(section) > 1;
}

export const hasTicked = (section: string, pr: number): boolean => section.includes(`(#${pr})`);

export function tickNextPr(plan: string, pr: number): string {
  return plan.replace(PRS_SECTION, (section) =>
    section.replace(UNCHECKED_ITEM, (_, item: string) => `- [x] ${item} (#${pr})`),
  );
}
