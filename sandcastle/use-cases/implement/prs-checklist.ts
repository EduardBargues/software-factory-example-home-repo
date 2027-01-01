import type { Comment } from "../../adapters/github/comments.ts";

const PRS_SECTION = /(?<=^## PRs[ \t\r]*$)[\s\S]*?(?=^## |(?![\s\S]))/m;
const PRS_HEADED_SECTION = /^## PRs[ \t\r]*$[\s\S]*?(?=^## |(?![\s\S]))/gm;
const UNCHECKED_ITEM = /^- \[ \] (.*?)[ \t\r]*$/m;
const UNCHECKED_ITEMS = new RegExp(UNCHECKED_ITEM, "gm");
const TICKED_ITEM = /^- \[[xX]\] .*/gm;
const PLAN_SECTION = /^## Plan progress[ \t\r]*$/m;

const PLAN_MARKER = "<!-- factory:plan -->";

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

const lastPrsSectionIn = (prBody: string) => [...prBody.matchAll(PRS_HEADED_SECTION)].at(-1);

const ANY_ITEM = /^- \[[ xX]\] .*(?:\r?\n|$)/gm;

const viewsIn = (section: string): string => section.replace(ANY_ITEM, "").trim();

export function withPlan(plan: string | undefined, prBody: string): string | undefined {
  const section = prsSectionOf(lastPrsSectionIn(prBody)?.[0] ?? "") ?? "";
  const planned = [...section.matchAll(UNCHECKED_ITEMS)];
  if (planned.length < (plan === undefined ? 2 : 1)) return plan;
  const earlier = (plan && prsSectionOf(plan)) || "";
  const items = [
    ...(earlier.match(TICKED_ITEM) ?? []).map((item) => item.trimEnd()),
    ...planned.map(([, item]) => `- [ ] ${item}`),
  ];
  const views = viewsIn(section) || viewsIn(earlier);
  const checklist = `${items.join("\n")}\n${views && `\n${views}\n`}`;
  if (!plan || !earlier) return `${PLAN_MARKER}\n## PRs\n\n${checklist}`;
  return plan.replace(PRS_SECTION, (found: string, start: number) => {
    const beforeNextSection = start + found.length < plan.length ? "\n" : "";
    return `\n\n${checklist}${beforeNextSection}`;
  });
}

export function linkedToPlan(prBody: string, url: string | undefined): string {
  const last = lastPrsSectionIn(prBody);
  const body = last
    ? `${prBody.slice(0, last.index)}${prBody.slice(last.index + last[0].length)}`.trimEnd()
    : prBody.trim();
  if (url === undefined) return body;
  const link = `[The ticket's plan](${url})`;
  return PLAN_SECTION.test(body)
    ? body.replace(PLAN_SECTION, (heading) => `${heading}\n\n${link}`)
    : `${body}\n\n## Plan progress\n\n${link}`;
}
