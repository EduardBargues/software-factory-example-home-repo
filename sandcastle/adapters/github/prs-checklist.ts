const PRS_SECTION = /(?<=^## PRs[ \t\r]*$)[\s\S]*?(?=^## |(?![\s\S]))/m;
const UNCHECKED_ITEM = /^- \[ \] /gm;

export function prsLeftIn(ticketBody: string): number {
  return PRS_SECTION.exec(ticketBody)?.[0].match(UNCHECKED_ITEM)?.length ?? 0;
}

export function hasLaterPrs(ticketBody: string): boolean {
  return prsLeftIn(ticketBody) > 1;
}

export function tickNextPr(ticketBody: string): string {
  return ticketBody.replace(PRS_SECTION, (section) => section.replace(/^- \[ \] /m, "- [x] "));
}
