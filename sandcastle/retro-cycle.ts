import { TASKS } from "./run-summary.ts";

export const REVIEW_MARKER = "## Automated review";
export const FACTORY_AUTHOR = "software-factory";

export type CycleTask = Exclude<(typeof TASKS)[number], "retro">;
const CYCLE_TASKS: readonly CycleTask[] = TASKS.filter((t): t is CycleTask => t !== "retro");

export type Comment = { author: string; body: string; at: string };
export type Commit = { oid: string; headline: string; at: string; authors: string[] };
export type TimelineEvent = {
  event: string;
  at: string | null;
  actor: string | null;
  label?: string | null;
  body?: string | null;
  source?: string | null;
};
export type Edit = { at: string; editor: string | null; diff: string | null };
export type Link = { number: number; title: string; state?: string };

export type Ticket = {
  number: number;
  title: string;
  body: string;
  state: string;
  labels: string[];
  timeline: TimelineEvent[];
  edits: Edit[];
  parent: Link | null;
  parentBody: string | null;
  subIssues: Link[];
  blockedBy: Link[];
  blocking: Link[];
};

export type Pr = {
  number: number;
  title: string;
  body: string;
  url: string;
  state: string;
  mergedAt: string | null;
  closedAt: string | null;
  headRefName: string;
  closingIssues: number[];
  commits: Commit[];
  comments: Comment[];
  timeline: TimelineEvent[];
};

export type Artifact = { name: string; expired: boolean; runId: number };
export type WorkflowRun = { task: CycleTask; id: number; conclusion: string };

const ARTIFACT_RE = /^run-([a-z]+)-(\d+)-\d+-\d+$/;

export function ticketOf(pr: Pr): number | null {
  const closing = pr.closingIssues[0];
  if (closing !== undefined) return closing;
  const m = /issue-(\d+)$/.exec(pr.headRefName);
  return m?.[1] ? Number(m[1]) : null;
}

const isReview = (c: Comment): boolean => c.body.startsWith(REVIEW_MARKER);

export function afterReview(pr: Pr): {
  reviewAt: string | null;
  report: string | null;
  commits: Commit[];
  comments: Comment[];
} {
  const review = pr.comments.filter(isReview).at(-1);
  if (!review) return { reviewAt: null, report: null, commits: [], comments: [] };
  const after = (at: string): boolean => at > review.at;
  return {
    reviewAt: review.at,
    report: review.body,
    commits: pr.commits.filter((c) => after(c.at) && !c.authors.includes(FACTORY_AUTHOR)),
    comments: pr.comments.filter((c) => after(c.at) && !isReview(c)),
  };
}

const oneLine = (s: string): string => s.replace(/\s+/g, " ").trim();
const list = (items: readonly string[]): string => (items.length ? items.join("\n") : "None.");
const commitLine = (c: Commit): string =>
  `- ${c.oid.slice(0, 8)} ${c.at} ${c.authors.join(", ")}: ${oneLine(c.headline)}`;
const commentLine = (c: Comment): string => `- ${c.at} ${c.author}: ${oneLine(c.body)}`;
const linkLine = (l: Link): string => `#${l.number} ${l.title}${l.state ? ` (${l.state})` : ""}`;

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

function outcomeOf(pr: Pr): string {
  if (pr.mergedAt) return `merged at ${pr.mergedAt}`;
  if (pr.closedAt) return `closed without merging at ${pr.closedAt}`;
  return `still ${pr.state.toLowerCase()}`;
}

export function renderPr(pr: Pr): string {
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
    `### ${e.at} by ${e.editor ?? "?"} (earlier version)`,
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

export function cycleRuns(input: {
  ticket: number;
  pr: number;
  artifacts: readonly Artifact[];
  workflowRuns: readonly WorkflowRun[];
  local: readonly string[];
}): { kept: Artifact[]; missing: string[] } {
  const targetOf = (task: CycleTask): number => (task === "review" ? input.pr : input.ticket);
  const ours = input.artifacts.filter((a) => {
    const m = ARTIFACT_RE.exec(a.name);
    const task = CYCLE_TASKS.find((t) => t === m?.[1]);
    return task !== undefined && Number(m?.[2]) === targetOf(task);
  });
  const withArtifact = new Set(ours.map((a) => a.runId));
  const missing = [
    ...ours.filter((a) => a.expired).map((a) => `${a.name}: the artifact expired`),
    ...input.workflowRuns
      .filter((r) => !withArtifact.has(r.id))
      .map((r) => `${r.task} run ${r.id} (${r.conclusion}): no kept artifact`),
    ...CYCLE_TASKS.filter((task) => {
      const prefix = `run-${task}-${targetOf(task)}-`;
      return (
        !ours.some((a) => a.name.startsWith(prefix)) &&
        !input.workflowRuns.some((r) => r.task === task) &&
        !input.local.some((f) => f.startsWith(prefix))
      );
    }).map((task) => `${task}: no run found for #${targetOf(task)}`),
  ];
  const kept = ours.filter((a) => !a.expired).sort((a, b) => a.runId - b.runId);
  return { kept, missing };
}

export function renderRunsIndex(runs: {
  kept: readonly Artifact[];
  local: readonly string[];
  missing: readonly string[];
}): string {
  return [
    "# Runs of this cycle",
    "",
    "Each kept run is a folder under `runs/` with its run summary and trimmed transcript (ADR-0015); local runs keep a run summary only.",
    "",
    "## Kept cloud runs",
    list(runs.kept.map((a) => `- runs/${a.name}/`)),
    "",
    "## Local runs",
    list(runs.local.map((f) => `- runs/local/${f}`)),
    "",
    "## Missing runs",
    list(runs.missing.map((m) => `- ${m}`)),
    "",
  ].join("\n");
}
