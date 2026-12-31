const PRS_SECTION = /(?<=^## PRs[ \t\r]*$)[\s\S]*?(?=^## |(?![\s\S]))/m;
const UNCHECKED_ITEM = /^- \[ \] (.*?)[ \t\r]*$/m;

const sectionOf = (ticketBody: string): string => PRS_SECTION.exec(ticketBody)?.[0] ?? "";

export function prsLeftIn(ticketBody: string): number {
  return sectionOf(ticketBody).match(new RegExp(UNCHECKED_ITEM, "gm"))?.length ?? 0;
}

export function hasTicked(ticketBody: string, pr: number): boolean {
  return sectionOf(ticketBody).includes(`(#${pr})`);
}

export function tickNextPr(ticketBody: string, pr: number): string {
  return ticketBody.replace(PRS_SECTION, (section) =>
    section.replace(UNCHECKED_ITEM, (_, item: string) => `- [x] ${item} (#${pr})`),
  );
}
