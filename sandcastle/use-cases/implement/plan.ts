const PRS_SECTION = /^## PRs[ \t\r]*$([\s\S]*?)(?=^## |(?![\s\S]))/m;
const UNCHECKED_ITEM = /^- \[ \] /gm;

export function hasLaterPrs(ticketBody: string): boolean {
  const section = PRS_SECTION.exec(ticketBody)?.[1] ?? "";
  return (section.match(UNCHECKED_ITEM)?.length ?? 0) > 1;
}
