import { PLAN_MARKER, PRS_SECTION, UNCHECKED_ITEMS, prsSectionOf } from "./prs-checklist.ts";

const PRS_HEADED_SECTION = /^## PRs[ \t\r]*$[\s\S]*?(?=^## |(?![\s\S]))/gm;

const TICKED_ITEM = /^- \[[xX]\] .*/gm;
const PLAN_SECTION = /^## Plan progress[ \t\r]*$/m;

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
