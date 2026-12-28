import type { SweepReport, SweptComment } from "./report.ts";

export type LinesShed = { deleted: number; added: number; adrAdded: number };

const inline = (s: string): string =>
  s
    .replace(/\s+/g, " ")
    .trim()
    .replace(/@(?=[A-Za-z0-9-])/g, "@\u200b");

function fence(s: string, lang: string): string {
  const longest = Math.max(0, ...[...s.matchAll(/`+/g)].map((m) => m[0].length));
  const f = "`".repeat(Math.max(3, longest + 1));
  return `${f}${lang}\n${s.replace(/\n+$/, "")}\n${f}`;
}

function code(s: string): string {
  const one = s.replace(/\s+/g, " ").trim().replace(/\|/g, "\\|");
  const longest = Math.max(0, ...[...one.matchAll(/`+/g)].map((m) => m[0].length));
  const f = "`".repeat(longest + 1);
  return longest ? `${f} ${one} ${f}` : `${f}${one}${f}`;
}

const cell = (s: string): string => inline(s).replace(/\|/g, "\\|");

type RationaleEntry = Extract<SweptComment, { category: "Rationale" }>;
type ExcuseEntry = Extract<SweptComment, { category: "Excuse" }>;

function destinationCell(d: RationaleEntry["destination"]): string {
  switch (d.kind) {
    case "adr":
      return `\`${d.ref}\``;
    case "code":
      return cell(d.ref);
    case "pr":
      return "this PR";
    case "deleted":
      return "deleted";
  }
}

function rationaleSection(rs: RationaleEntry[]): string[] {
  if (!rs.length) return [];
  const quotes = rs.flatMap((r) =>
    r.destination.kind === "pr"
      ? ["", `${code(r.location)}:`, "", fence(r.destination.quote, "text")]
      : [],
  );
  return [
    "",
    "## Rationale moved",
    "",
    "| Old location | Destination |",
    "|---|---|",
    ...rs.map((r) => `| ${code(r.location)} | ${destinationCell(r.destination)} |`),
    ...quotes,
  ];
}

function excuseSection(es: ExcuseEntry[]): string[] {
  if (!es.length) return [];
  const byIssue = new Map<number, ExcuseEntry[]>();
  for (const e of es) byIssue.set(e.issue.number, [...(byIssue.get(e.issue.number) ?? []), e]);
  return [
    "",
    "## Excuses",
    "",
    ...[...byIssue.entries()].map(([n, group]) => {
      const first = group[0]!.issue;
      const where = group.map((e) => code(e.location)).join(", ");
      return `- #${n} "${inline(first.title)}": ${first.action}, with locations ${where}`;
    }),
  ];
}

export function prBodyOf(r: SweepReport, sweptFile: string, linesShed: LinesShed): string {
  const { deleted, added, adrAdded } = linesShed;
  const rationales = r.comments.filter((c): c is RationaleEntry => c.category === "Rationale");
  const excuses = r.comments.filter((c): c is ExcuseEntry => c.category === "Excuse");
  return [
    "## Summary",
    "",
    inline(r.summary),
    "",
    fence(r.sketch, "diff"),
    "",
    "## Evidence",
    "",
    `- **Before:** ${inline(r.evidence.before)}`,
    `  **After:** ${inline(r.evidence.after)}`,
    "",
    "## Merge Danger",
    "",
    `**Door:** ${r.merge_danger.door}`,
    "",
    `**Blast Radius:** ${inline(r.merge_danger.blast_radius)}`,
    "",
    inline(r.merge_danger.note),
    "",
    "## Classification",
    "",
    "| Old location | Comment | Category |",
    "|---|---|---|",
    ...r.comments.map((c) => `| ${code(c.location)} | ${code(c.comment)} | ${c.category} |`),
    ...rationaleSection(rationales),
    ...excuseSection(excuses),
    "",
    "## Lines shed",
    "",
    `${code(sweptFile)}: ${deleted - added} lines shed (${deleted} deleted, ${added} added). ADR lines added: ${adrAdded}.`,
  ].join("\n");
}
