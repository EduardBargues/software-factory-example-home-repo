import type {
  Commit,
  IssueEdit,
  LinkedIssue,
  TimelineEvent,
} from "../../adapters/github/histories.ts";
import type { ExploreReport } from "./step-files.ts";

const REVIEW_MARKER = "## Automated review";
const FACTORY_AUTHOR = "software-factory";

export type Comment = { author: string; body: string; at: string };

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

type StagedPr = {
  number: number;
  title: string;
  body: string;
  url: string;
  mergedAt: string | null;
  closedAt: string;
  headRefName: string;
  commits: Commit[];
  comments: Comment[];
  timeline: TimelineEvent[];
};

type LocalRun = { summary: string; transcript: string | null };

const isReview = (c: Comment): boolean => c.body.startsWith(REVIEW_MARKER);

function afterReview(pr: StagedPr): {
  reviewAt: string | null;
  report: string | null;
  commits: Commit[];
  comments: Comment[];
} {
  const reviews = pr.comments.filter(isReview);
  const first = reviews[0];
  const latest = reviews.at(-1);
  if (!first || !latest) return { reviewAt: null, report: null, commits: [], comments: [] };
  const after = (at: string): boolean => at > first.at;
  return {
    reviewAt: first.at,
    report: latest.body,
    commits: pr.commits.filter((c) => after(c.at) && !c.authors.includes(FACTORY_AUTHOR)),
    comments: pr.comments.filter((c) => after(c.at) && !isReview(c)),
  };
}

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();
const list = (items: readonly string[]): string => (items.length ? items.join("\n") : "None.");
const commitLine = (c: Commit): string =>
  `- ${c.oid.slice(0, 8)} ${c.at} ${c.authors.join(", ")}: ${oneLine(c.headline)}`;
const commentLine = (c: Comment): string => `- ${c.at} ${c.author}: ${oneLine(c.body)}`;
const linkLine = (l: LinkedIssue): string =>
  `#${l.number} ${l.title}${l.state ? ` (${l.state})` : ""}`;

function eventLines(e: TimelineEvent): string[] {
  const head = [
    `- ${e.at ?? "?"} ${e.event}`,
    e.label ? ` ${e.label}` : "",
    e.actor ? ` by ${e.actor}` : "",
    e.source ? ` from ${e.source}` : "",
  ].join("");
  const quoted = e.body ? e.body.split("\n").map((l) => `  > ${l}`) : [];
  return [head, ...quoted];
}

const timeline = (events: readonly TimelineEvent[]): string =>
  events.length ? events.flatMap(eventLines).join("\n") : "None.";

const outcomeOf = ({ mergedAt, closedAt }: StagedPr): string =>
  mergedAt ? `merged at ${mergedAt}` : `closed without merging at ${closedAt}`;

export function renderPr(pr: StagedPr): string {
  const after = afterReview(pr);
  return [
    `# PR #${pr.number}: ${pr.title}`,
    "",
    `**URL:** ${pr.url} · **Branch:** ${pr.headRefName} · **Outcome:** ${outcomeOf(pr)}`,
    "",
    "## Body",
    "",
    pr.body || "None.",
    "",
    "## Commits",
    list(pr.commits.map(commitLine)),
    "",
    "## Review report",
    "",
    after.report ?? "No review report found on this PR.",
    "",
    "## After review (human)",
    "",
    "Commits by commit date after the first review report; a commit made earlier and pushed later shows only in the timeline.",
    "",
    "### Commits",
    list(after.commits.map(commitLine)),
    "",
    "### Comments",
    list(after.comments.map(commentLine)),
    "",
    "## Comments",
    list(pr.comments.filter((c) => !isReview(c)).map(commentLine)),
    "",
    "## Timeline",
    timeline(pr.timeline),
    "",
  ].join("\n");
}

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

const bulletsOf = (items: readonly string[]): string => list(items.map((i) => `- ${oneLine(i)}`));

export function renderExplore(r: ExploreReport, runUrl: string): string {
  return [
    `# Explore verdict: ${r.verdict.value}`,
    "",
    `**Run:** ${runUrl}`,
    "",
    "## Reason",
    "",
    oneLine(r.verdict.reason),
    "",
    "## Request",
    "",
    oneLine(r.request),
    "",
    "## Readiness",
    "",
    r.readiness.ready ? "Ready." : "Not ready.",
    "",
    "### Gaps",
    bulletsOf(r.readiness.gaps),
    "",
    "## Risks / open questions",
    bulletsOf(r.risks),
    "",
    "## Possible duplicates",
    bulletsOf(r.duplicates.map((d) => `${d.ticket}: ${d.reason}`)),
    "",
    "## Where",
    bulletsOf(r.where.map((w) => `${w.path}: ${w.note}`)),
    "",
    "## Blast radius, door and size",
    "",
    `- Blast radius: ${r.blast_radius.level}, ${oneLine(r.blast_radius.note)}`,
    `- Door: ${r.door.type}, ${oneLine(r.door.note)}`,
    `- Size: ${r.size.prs} PRs, ${oneLine(r.size.note)}`,
    "",
  ].join("\n");
}

const localLine = ({ summary, transcript }: LocalRun): string =>
  `- runs/local/${summary} · ${transcript ? `runs/local/${transcript}` : "no transcript kept"}`;

export function renderRunsIndex(runs: {
  kept: readonly { name: string }[];
  local: readonly LocalRun[];
  missing: readonly string[];
}): string {
  return [
    "# Runs of this cycle",
    "",
    "Each kept run is a folder under `runs/` with its run summary and trimmed transcript (ADR-0015). Each local run is the same pair of files under `runs/local/`.",
    "",
    "## Kept cloud runs",
    list(runs.kept.map((a) => `- runs/${a.name}/`)),
    "",
    "## Local runs",
    list(runs.local.map(localLine)),
    "",
    "## Missing runs",
    list(runs.missing.map((m) => `- ${m}`)),
    "",
  ].join("\n");
}
