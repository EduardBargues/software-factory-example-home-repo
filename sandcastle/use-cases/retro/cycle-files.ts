import type { Commit, TimelineEvent } from "../../adapters/github/histories.ts";
import { list, oneLine, timeline } from "./cycle-lines.ts";

const REVIEW_MARKER = "## Automated review";
const FACTORY_AUTHOR = "software-factory";

export type Comment = { author: string; body: string; at: string };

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

const commitLine = (c: Commit): string =>
  `- ${c.oid.slice(0, 8)} ${c.at} ${c.authors.join(", ")}: ${oneLine(c.headline)}`;
const commentLine = (c: Comment): string => `- ${c.at} ${c.author}: ${oneLine(c.body)}`;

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
