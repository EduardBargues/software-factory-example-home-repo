const PRS_SECTION = /(?<=^## PRs[ \t\r]*$)[\s\S]*?(?=^## |(?![\s\S]))/m;
const UNCHECKED_ITEM = /^- \[ \] (.*?)[ \t\r]*$/m;
const UNCHECKED_ITEMS = new RegExp(UNCHECKED_ITEM, "gm");

export const prsSectionOf = (ticketBody: string): string | undefined =>
  PRS_SECTION.exec(ticketBody)?.[0];

export function prsLeftIn(section: string): number {
  return section.match(UNCHECKED_ITEMS)?.length ?? 0;
}

export function hasLaterPrs(ticketBody: string): boolean {
  const section = prsSectionOf(ticketBody);
  return section !== undefined && prsLeftIn(section) > 1;
}

export const hasTicked = (section: string, pr: number): boolean => section.includes(`(#${pr})`);

export function tickNextPr(ticketBody: string, pr: number): string {
  return ticketBody.replace(PRS_SECTION, (section) =>
    section.replace(UNCHECKED_ITEM, (_, item: string) => `- [x] ${item} (#${pr})`),
  );
}

const TICKED_ITEM = /^- \[[xX]\] .*/gm;

export function withPlan(ticketBody: string, prBody: string): string {
  const plan = [...prBody.matchAll(new RegExp(PRS_SECTION, "gm"))].at(-1)?.[0] ?? "";
  const planned = [...plan.matchAll(UNCHECKED_ITEMS)];
  const section = prsSectionOf(ticketBody);
  if (planned.length < (section === undefined ? 2 : 1)) return ticketBody;
  const checklist = (ticked: string[]) =>
    [...ticked.map((item) => item.trimEnd()), ...planned.map(([, item]) => `- [ ] ${item}`)].join(
      "\n",
    );
  if (section === undefined) {
    return `${ticketBody.trimEnd()}\n\n## PRs\n\n${checklist([])}\n`;
  }
  return ticketBody.replace(PRS_SECTION, (_, start: number) => {
    const beforeNextSection = start + section.length < ticketBody.length ? "\n\n" : "\n";
    return `\n\n${checklist(section.match(TICKED_ITEM) ?? [])}${beforeNextSection}`;
  });
}
