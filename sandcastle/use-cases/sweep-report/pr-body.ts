import type { SweepReport, SweptComment } from "./shape.ts";

export type LinesShed = { deleted: number; added: number; adrAdded: number };

type Rationale = Extract<SweptComment, { category: "Decision record" }>;
type Excuse = Extract<SweptComment, { category: "Excuse" }>;

const onOneLine = (text: string): string => text.replace(/\s+/g, " ").trim();

const inline = (text: string): string =>
  onOneLine(text)
    .replace(/@(?=[A-Za-z0-9-])/g, "@\u200b")
    .replace(/<(?=[A-Za-z/!?])/g, "<\u200b");

const cell = (text: string): string => inline(text).replace(/\|/g, "\\|");

const longestBacktickRun = (text: string): number =>
  Math.max(0, ...[...text.matchAll(/`+/g)].map(([run]) => run.length));

function fence(text: string, language: string): string {
  const marks = "`".repeat(Math.max(3, longestBacktickRun(text) + 1));
  return `${marks}${language}\n${text.replace(/\n+$/, "")}\n${marks}`;
}

function code(text: string): string {
  const line = onOneLine(text).replace(/\|/g, "\\|");
  const backticks = longestBacktickRun(line);
  const marks = "`".repeat(backticks + 1);
  return backticks > 0 ? `${marks} ${line} ${marks}` : `${marks}${line}${marks}`;
}

function destinationCell(destination: Rationale["destination"]): string {
  switch (destination.kind) {
    case "adr":
      return code(destination.ref);
    case "code":
      return cell(destination.ref);
    case "pr":
      return "this PR";
    case "deleted":
      return "deleted";
  }
}

function rationaleSection(rationales: Rationale[]): string[] {
  if (rationales.length === 0) return [];
  return [
    "",
    "## Decision records moved",
    "",
    "| Old location | Destination |",
    "|---|---|",
    ...rationales.map(
      ({ location, destination }) => `| ${code(location)} | ${destinationCell(destination)} |`,
    ),
    ...rationales.flatMap(({ location, destination }) =>
      destination.kind === "pr"
        ? ["", `${code(location)}:`, "", fence(destination.quote, "text")]
        : [],
    ),
  ];
}

function excuseSection(excuses: Excuse[]): string[] {
  if (excuses.length === 0) return [];
  const byIssue = Map.groupBy(excuses, ({ issue }) => issue.number);
  return [
    "",
    "## Excuses",
    "",
    ...[...byIssue.values()].flatMap((group) => {
      const locations = group.map(({ location }) => code(location)).join(", ");
      return group
        .slice(0, 1)
        .map(
          ({ issue: { number, title, action } }) =>
            `- #${number} "${inline(title)}": ${action}, with locations ${locations}`,
        );
    }),
  ];
}

export function prBodyOf(report: SweepReport, sweptFile: string, linesShed: LinesShed): string {
  const { summary, sketch, evidence, merge_danger: danger, comments } = report;
  const { deleted, added, adrAdded } = linesShed;
  return [
    "## Summary",
    "",
    inline(summary),
    "",
    fence(sketch, "diff"),
    "",
    "## Evidence",
    "",
    `- **Before:** ${inline(evidence.before)}`,
    `  **After:** ${inline(evidence.after)}`,
    "",
    "## Merge Danger",
    "",
    `**Door:** ${danger.door}`,
    "",
    `**Blast Radius:** ${inline(danger.blast_radius)}`,
    "",
    inline(danger.note),
    "",
    "## Classification",
    "",
    "| Old location | Comment | Category |",
    "|---|---|---|",
    ...comments.map(
      ({ location, comment, category }) => `| ${code(location)} | ${code(comment)} | ${category} |`,
    ),
    ...rationaleSection(comments.filter((swept) => swept.category === "Decision record")),
    ...excuseSection(comments.filter((swept) => swept.category === "Excuse")),
    "",
    "## Lines shed",
    "",
    `${code(sweptFile)}: ${deleted - added} lines shed (${deleted} deleted, ${added} added). ADR lines added: ${adrAdded}.`,
  ].join("\n");
}
