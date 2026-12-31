const PRS_SECTION = /(?<=^## PRs[ \t\r]*$)[\s\S]*?(?=^## |(?![\s\S]))/m;
const UNCHECKED_ITEM = /^- \[ \] (.*?)[ \t\r]*$/m;

export const prsSectionOf = (ticketBody: string): string | undefined =>
  PRS_SECTION.exec(ticketBody)?.[0];

export function prsLeftIn(section: string): number {
  return section.match(new RegExp(UNCHECKED_ITEM, "gm"))?.length ?? 0;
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

const TICKED_ITEM = /^- \[x\] .*/gm;

export function withPlan(ticketBody: string, summary: string): string {
  const left = [...(prsSectionOf(summary) ?? "").matchAll(new RegExp(UNCHECKED_ITEM, "gm"))];
  if (left.length === 0) return ticketBody;
  const items = (ticked: string[]) =>
    [...ticked.map((item) => item.trimEnd()), ...left.map(([, item]) => `- [ ] ${item}`)].join(
      "\n",
    );
  if (prsSectionOf(ticketBody) === undefined) {
    return `${ticketBody.trimEnd()}\n\n## PRs\n\n${items([])}\n`;
  }
  return ticketBody.replace(PRS_SECTION, (section, at: number) => {
    const end = at + section.length < ticketBody.length ? "\n\n" : "\n";
    return `\n\n${items(section.match(TICKED_ITEM) ?? [])}${end}`;
  });
}
