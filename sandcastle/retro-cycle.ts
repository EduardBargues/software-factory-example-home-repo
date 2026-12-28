import { TARGET_KIND, TASKS } from "./run-summary.ts";

export const REVIEW_MARKER = "## Automated review";
export const FACTORY_AUTHOR = "software-factory";

export type CycleTask = Exclude<(typeof TASKS)[number], "retro">;
export const CYCLE_TASKS: readonly CycleTask[] = TASKS.filter((t): t is CycleTask => t !== "retro");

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

export type Artifact = { id: number; name: string; expired: boolean; runId: number };
export type LocalRun = { summary: string; transcript: string | null };
export type WorkflowRun = { task: CycleTask; id: number; conclusion: string };

const ARTIFACT_RE = /^run-([a-z]+)-(\d+)-\d+-\d+$/;

export function ticketOf(pr: Pr): number | null {
  const closing = pr.closingIssues[0];
  if (closing !== undefined) return closing;
  const m = /issue-(\d+)$/.exec(pr.headRefName);
  return m?.[1] ? Number(m[1]) : null;
}

type StagedPr = Omit<Pr, "state" | "closingIssues">;

const isReview = (c: Comment): boolean => c.body.startsWith(REVIEW_MARKER);

export function afterReview(pr: StagedPr): {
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

export type PrOutcome = "merged" | "closed" | "open";

export const prOutcome = (pr: Pick<Pr, "mergedAt" | "closedAt">): PrOutcome =>
  pr.mergedAt ? "merged" : pr.closedAt ? "closed" : "open";

const OUTCOME_LINE: Record<PrOutcome, (pr: StagedPr) => string> = {
  merged: (pr) => `merged at ${pr.mergedAt}`,
  closed: (pr) => `closed without merging at ${pr.closedAt}`,
  open: () => "still open",
};

const outcomeOf = (pr: StagedPr): string => OUTCOME_LINE[prOutcome(pr)](pr);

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

export type CycleTarget = { task: CycleTask; target: number; prefix: string };

export function cycleTargets(ticket: number | null, pr: number): CycleTarget[] {
  return CYCLE_TASKS.flatMap((task) => {
    const target = TARGET_KIND[task] === "pr" ? pr : ticket;
    return target === null ? [] : [{ task, target, prefix: `run-${task}-${target}-` }];
  });
}

export function cycleRuns(input: {
  ticket: number | null;
  pr: number;
  artifacts: readonly Artifact[];
  workflowRuns: readonly WorkflowRun[];
  local: readonly string[];
}): { kept: Artifact[]; missing: string[] } {
  const targets = cycleTargets(input.ticket, input.pr);
  const ours = input.artifacts.filter((a) => {
    const m = ARTIFACT_RE.exec(a.name);
    return targets.some((t) => t.task === m?.[1] && t.target === Number(m?.[2]));
  });
  const withArtifact = new Set(ours.map((a) => a.runId));
  const missing = [
    ...ours.filter((a) => a.expired).map((a) => `${a.name}: the artifact expired`),
    ...input.workflowRuns
      .filter((r) => !withArtifact.has(r.id))
      .map(
        (r) =>
          `${r.task} run ${r.id} (${r.conclusion}): no kept artifact (the agent may not have run)`,
      ),
    ...targets
      .filter(
        ({ task, prefix }) =>
          !ours.some((a) => a.name.startsWith(prefix)) &&
          !input.workflowRuns.some((r) => r.task === task) &&
          !input.local.some((f) => f.startsWith(prefix)),
      )
      .map(({ task, target }) => `${task}: no run found for #${target}`),
  ];
  const kept = ours.filter((a) => !a.expired).sort((a, b) => a.runId - b.runId);
  return { kept, missing };
}

const localLine = ({ summary, transcript }: LocalRun): string =>
  `- runs/local/${summary} · ${transcript ? `runs/local/${transcript}` : "no transcript kept"}`;

export function renderRunsIndex(runs: {
  kept: readonly Artifact[];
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
