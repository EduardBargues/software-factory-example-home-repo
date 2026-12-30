const PRS_SECTION = /^## PRs\n([\s\S]*?)(?=^## |(?![\s\S]))/m;
const UNCHECKED_ITEM = /^- \[ \] /gm;

export function prsLeftIn(ticketBody: string): number {
  const section = PRS_SECTION.exec(ticketBody)?.[1] ?? "";
  return section.match(UNCHECKED_ITEM)?.length ?? 0;
}
