const PRS_SECTION = /(?<=^## PRs[ \t\r]*$)[\s\S]*?(?=^## |(?![\s\S]))/m;
const UNCHECKED_ITEM = /^- \[ \] (.*?)[ \t\r]*$/m;

export const prsSectionOf = (ticketBody: string): string | undefined =>
  PRS_SECTION.exec(ticketBody)?.[0];

export function prsLeftIn(section: string): number {
  return section.match(new RegExp(UNCHECKED_ITEM, "gm"))?.length ?? 0;
}

const TICKED_ITEM = /^- \[x\] .*\(#(\d+)\)[ \t\r]*$/m;

export function firstTickedPr(ticketBody: string): number | undefined {
  const tag = TICKED_ITEM.exec(prsSectionOf(ticketBody) ?? "")?.[1];
  return tag ? Number(tag) : undefined;
}

export const hasTicked = (section: string, pr: number): boolean => section.includes(`(#${pr})`);

export function tickNextPr(ticketBody: string, pr: number): string {
  return ticketBody.replace(PRS_SECTION, (section) =>
    section.replace(UNCHECKED_ITEM, (_, item: string) => `- [x] ${item} (#${pr})`),
  );
}
