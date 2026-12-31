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

const TICKED_ITEM = /^- \[x\] .*/gm;

export function withPlan(ticketBody: string, prBody: string): string {
  const planned = [...(prsSectionOf(prBody) ?? "").matchAll(UNCHECKED_ITEMS)];
  if (planned.length === 0) return ticketBody;
  const checklist = (ticked: string[]) =>
    [...ticked.map((item) => item.trimEnd()), ...planned.map(([, item]) => `- [ ] ${item}`)].join(
      "\n",
    );
  if (prsSectionOf(ticketBody) === undefined) {
    return `${ticketBody.trimEnd()}\n\n## PRs\n\n${checklist([])}\n`;
  }
  return ticketBody.replace(PRS_SECTION, (section, start: number) => {
    const beforeNextSection = start + section.length < ticketBody.length ? "\n\n" : "\n";
    return `\n\n${checklist(section.match(TICKED_ITEM) ?? [])}${beforeNextSection}`;
  });
}
