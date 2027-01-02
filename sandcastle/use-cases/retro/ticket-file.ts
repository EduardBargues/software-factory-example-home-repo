import type { IssueEdit, LinkedIssue, TimelineEvent } from "../../adapters/github/histories.ts";
import { list, oneLine, timeline } from "./cycle-lines.ts";
import type { ExploreReport } from "./step-files.ts";

type Ticket = {
  number: number;
  title: string;
  body: string;
  state: string;
  labels: string[];
  timeline: TimelineEvent[];
  edits: IssueEdit[];
  parent: LinkedIssue | null;
  parentBody: string | null;
  subIssues: LinkedIssue[];
  blockedBy: LinkedIssue[];
  blocking: LinkedIssue[];
};

const linkLine = (l: LinkedIssue): string =>
  `#${l.number} ${l.title}${l.state ? ` (${l.state})` : ""}`;

export function renderTicket(t: Ticket): string {
  const links = [
    t.parent ? `- Parent: ${linkLine(t.parent)}` : null,
    ...t.subIssues.map((l) => `- Sub-issue: ${linkLine(l)}`),
    ...t.blockedBy.map((l) => `- Blocked by: ${linkLine(l)}`),
    ...t.blocking.map((l) => `- Blocking: ${linkLine(l)}`),
  ].filter((l): l is string => l !== null);
  const edits = t.edits.flatMap((e) => [
    "",
    `### ${e.at} by ${e.editor ?? "?"} (body as of this edit)`,
    "",
    e.diff ?? "(empty)",
  ]);
  return [
    `# Ticket #${t.number}: ${t.title}`,
    "",
    `**State:** ${t.state} · **Labels:** ${t.labels.join(", ") || "none"}`,
    "",
    "## Body",
    "",
    t.body || "None.",
    "",
    "## Links",
    list(links),
    "",
    "## Timeline",
    timeline(t.timeline),
    "",
    "## Body edits",
    ...(edits.length ? edits : ["", "None."]),
    "",
    ...(t.parent
      ? [`## Parent #${t.parent.number}: ${t.parent.title}`, "", t.parentBody || "None.", ""]
      : []),
  ].join("\n");
}

const section = (title: string, items: readonly string[]): string[] => [
  `## ${title}`,
  list(items.map((i) => `- ${oneLine(i)}`)),
  "",
];

export const renderExplore = (r: ExploreReport, runUrl: string): string =>
  [
    `# Explore verdict: ${r.verdict.value}`,
    "",
    `**Run:** ${runUrl} · **Ready:** ${r.readiness.ready ? "yes" : "no"}`,
    "",
    ...section("Reason", [r.verdict.reason]),
    ...section("Request", [r.request]),
    ...section("Gaps", r.readiness.gaps),
    ...section("Risks / open questions", r.risks),
    ...section(
      "Possible duplicates",
      r.duplicates.map((d) => `${d.ticket}: ${d.reason}`),
    ),
    ...section(
      "Where",
      r.where.map((w) => `${w.path}: ${w.note}`),
    ),
    ...section("Blast radius, door and size", [
      `blast radius ${r.blast_radius.level}: ${r.blast_radius.note}`,
      `door ${r.door.type}: ${r.door.note}`,
      `${r.size.prs} PRs: ${r.size.note}`,
    ]),
  ].join("\n");
