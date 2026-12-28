import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cloudSettings } from "../../claude-settings/interface.ts";
import type { ClaudeSettings } from "../../claude-settings/interface.ts";
import { buildExploreReport, exploreJsonSchema } from "../../explore-report.ts";
import type { ExploreReport, Verdict } from "../../explore-report.ts";
import { easyCallHandOff } from "../../hand-off.ts";
import type { HandOff } from "../../hand-off.ts";
import { RECENT_DAYS, renderTicketIndex } from "../../ticket-index.ts";
import { GithubError } from "../../adapters/github/client.ts";
import { commentOn } from "../../adapters/github/comments.ts";
import {
  addLabels,
  issuesOf,
  openBlockersOf,
  readIssue,
  removeLabel,
} from "../../adapters/github/issues.ts";

export type TicketRef = { repo: string; number: number };

export type ExploreAgentRequest = ClaudeSettings & { prompt: string; jsonSchema: string };

export type ExploreDependencies = {
  github: typeof fetch;
  claude: (request: ExploreAgentRequest) => Promise<string>;
  checkout: string;
  supportedRepos: readonly [string, ...string[]];
  now: () => Date;
};

export type ExploreRefusal =
  | { reason: "unsupported-repo"; supported: readonly string[] }
  | { reason: "ticket-not-found" }
  | { reason: "ticket-closed" }
  | { reason: "open-blockers"; blockers: readonly TicketRef[] }
  | { reason: "owned-by-local-factory" };

export type ExploreFailure =
  | { reason: "invalid-report"; errors: readonly string[] }
  | { reason: "github-failed"; error: string }
  | { reason: "claude-failed"; error: string };

export type Exploration =
  | { result: "explored"; report: ExploreReport }
  | { result: "refused"; refusal: ExploreRefusal }
  | { result: "failed"; failure: ExploreFailure };

export type Explore = (
  ticket: TicketRef,
  dependencies: ExploreDependencies,
) => Promise<Exploration>;

const PROMPT_FILE = new URL("../../../prompts/python/explore.prompt.md", import.meta.url);
const DAY_MS = 24 * 60 * 60 * 1000;

const HAND_OFFS: Record<Verdict, (report: ExploreReport) => HandOff> = {
  "easy-call": easyCallHandOff,
  "needs-a-human": () => ({
    note: "🧑‍🏫 **Next step:** apply the `agent:grill-with-docs` label to grill this ticket in Slack, or pick it up by hand.",
  }),
  blocked: () => ({
    note: "⛔ **Next step:** add what is missing, then apply the `agent:explore` label again.",
  }),
};

const refused = (refusal: ExploreRefusal): Exploration => ({ result: "refused", refusal });

const failed = (failure: ExploreFailure): Exploration => ({ result: "failed", failure });

class ClaudeError extends Error {}

const claudeAnswer = async (
  claude: ExploreDependencies["claude"],
  request: ExploreAgentRequest,
) => {
  try {
    return await claude(request);
  } catch (error) {
    throw new ClaudeError(error instanceof Error ? error.message : String(error));
  }
};

const run: Explore = async (ref, { github, claude, checkout, supportedRepos, now }) => {
  if (!supportedRepos.includes(ref.repo)) {
    return refused({ reason: "unsupported-repo", supported: supportedRepos });
  }
  const ticket = await readIssue(ref, github);
  if (!ticket) return refused({ reason: "ticket-not-found" });
  if (!ticket.open) return refused({ reason: "ticket-closed" });
  if (ticket.labels.includes("sf:local")) return refused({ reason: "owned-by-local-factory" });
  const blockers = await openBlockersOf(ref, github);
  if (blockers.length) return refused({ reason: "open-blockers", blockers });

  const others = await issuesOf(
    ref.repo,
    { closedSince: new Date(now().getTime() - RECENT_DAYS * DAY_MS) },
    github,
  );
  mkdirSync(join(checkout, ".factory"), { recursive: true });
  writeFileSync(
    join(checkout, ".factory/ticket.md"),
    `# Ticket #${ref.number}\n\n## Title\n${ticket.title}\n\n## Body\n${ticket.body}\n`,
  );
  writeFileSync(
    join(checkout, ".factory/tickets.md"),
    renderTicketIndex(others, ref.number, now()),
  );

  const answer = await claudeAnswer(claude, {
    ...cloudSettings("explore"),
    prompt: readFileSync(PROMPT_FILE, "utf8"),
    jsonSchema: exploreJsonSchema,
  });
  const built = buildExploreReport(answer, { repoRoot: checkout });
  if (!built.ok) return failed({ reason: "invalid-report", errors: built.errors });

  const handOff = HAND_OFFS[built.verdict](built.report);
  await commentOn(ref, `${built.comment}\n\n${handOff.note}`, github);
  const verdict = `verdict:${built.verdict}`;
  const labels = await addLabels(ref, ["sf:github", verdict], github);
  for (const label of labels) {
    if (label.startsWith("verdict:") && label !== verdict) await removeLabel(ref, label, github);
  }
  if (handOff.label) await addLabels(ref, [handOff.label], github);
  return { result: "explored", report: built.report };
};

export const explore: Explore = async (ref, dependencies) => {
  try {
    return await run(ref, dependencies);
  } catch (error) {
    if (error instanceof GithubError) {
      return failed({ reason: "github-failed", error: error.message });
    }
    if (error instanceof ClaudeError) {
      return failed({ reason: "claude-failed", error: error.message });
    }
    throw error;
  }
};
