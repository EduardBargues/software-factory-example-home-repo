import { z } from "zod";
import { OWNER_REPO, inline, parseJson, repoPath, text, zodErrors } from "./report-core.ts";
import { leakErrors } from "./report-leaks.ts";
import { EFFORT_SIZES, FACTORY_ASPECTS, IMPACT_LEVELS } from "./proposals.ts";

const HOME_REPO = "EduardBargues/software-factory-example-home-repo";

export type RetroCheckRequest = { output: string; repo: string };

export type RetroCheckDependencies = { checkout: string; home: string };

export type CheckedRetroReport =
  | { kind: "valid"; summary: string; proposals: RetroProposal[] }
  | { kind: "invalid"; errors: string[] };

const RETRO_LAYERS = [
  "ticket-writing",
  "ticket-quality",
  "automated-check",
  "coding-standard",
  "task-skill",
  "steering",
  "tooling",
] as const;

const REPO_RE = new RegExp(`^${OWNER_REPO}$`);

const proposalShape = z.strictObject({
  title: text(120, "The proposal as a ticket title."),
  layer: z
    .enum(RETRO_LAYERS)
    .describe(
      "The cheapest layer where a change would have caught the problem. ticket-writing: grilling, to-spec, to-tickets. ticket-quality: ticket-quality.md and the explore gate. automated-check: a lint, hook, test or CI job. coding-standard: CODING_STANDARDS.md, enforced by review. task-skill: a task skill or task prompt. steering: CLAUDE.md and navigation pointers. tooling: the runner, staged inputs, tool economy, information access.",
    ),
  repo: z
    .string()
    .regex(REPO_RE, "must be owner/name")
    .describe(`The repo the change lands in, as owner/name: the PR's own repo or ${HOME_REPO}.`),
  problem: text(300, "What went wrong or cost too much."),
  evidence: z
    .array(
      z.strictObject({
        cites: text(
          300,
          "The run (task and run id or artifact) or the ticket event (body edit, label, comment, explore verdict, escalation) it cites.",
        ),
        happened: text(300, "What happened in it."),
      }),
    )
    .min(1)
    .max(5)
    .describe("Where the problem shows in the cycle."),
  change: text(300, "The change to make."),
  paths: z
    .array(repoPath)
    .min(1)
    .max(10)
    .describe("The repo-relative files or directories the change touches."),
  impact: z
    .strictObject({
      level: z.enum(IMPACT_LEVELS),
      reason: text(300, "The priced saving and the trade-off."),
    })
    .describe("What the change is worth."),
  effort: z
    .strictObject({
      size: z.enum(EFFORT_SIZES),
      reason: text(300, "Why this size."),
    })
    .describe("What the change costs to build."),
  aspects: z
    .array(z.enum(FACTORY_ASPECTS))
    .min(1)
    .describe("Every quality of the factory the change improves."),
  worth_a_ticket: z
    .boolean()
    .describe("Whether the priced saving clearly outweighs the trade-off."),
});

const shape = z
  .strictObject({
    summary: text(
      500,
      "The cycle and what the retro found, in one or two sentences, then each candidate dropped for matching an out-of-scope record and the record it matched, as many as fit, then how many more.",
    ),
    proposals: z
      .array(proposalShape)
      .describe(
        "Every candidate improvement, except one already fixed or matching an out-of-scope record; none is left out, however small, hard or low-value. List each proposal once: no two share a title and a repo. Empty when the cycle shows nothing to improve or every candidate was dropped. The runner ranks them.",
      ),
  })
  .describe("The retro report. The runner validates it, ranks the proposals and renders them.");

export type RetroProposal = z.infer<typeof proposalShape>;

export const retroJsonSchema = JSON.stringify(shape.toJSONSchema({ target: "draft-07" }));

const namedProposal = z
  .object({
    title: z.string().nullable().catch(null),
    repo: z.string().regex(REPO_RE).nullable().catch(null),
  })
  .catch({ title: null, repo: null });
const namedProposals = z.object({ proposals: z.array(namedProposal) }).catch({ proposals: [] });

const impactOf = (p: RetroProposal): number => IMPACT_LEVELS.indexOf(p.impact.level) + 1;
const impactPerEffort = (p: RetroProposal): number =>
  impactOf(p) / (EFFORT_SIZES.indexOf(p.effort.size) + 1);

const ranked = (proposals: readonly RetroProposal[]): RetroProposal[] =>
  proposals.toSorted(
    (a, b) =>
      Number(b.worth_a_ticket) - Number(a.worth_a_ticket) ||
      impactPerEffort(b) - impactPerEffort(a) ||
      impactOf(b) - impactOf(a),
  );

const allowedRepos = (prRepo: string): string[] => [...new Set([prRepo, HOME_REPO])];

const allowedRepo = (repo: string, prRepo: string): string | undefined =>
  allowedRepos(prRepo).find((allowed) => allowed.toLowerCase() === repo.toLowerCase());

function namingErrors(data: unknown, prRepo: string): string[] {
  const seen = new Map<string, number>();
  return namedProposals.parse(data).proposals.flatMap(({ title, repo }, index) => {
    if (repo === null) return [];
    const errors: string[] = [];
    if (!allowedRepo(repo, prRepo)) {
      errors.push(
        `proposals[${index}].repo: must be ${allowedRepos(prRepo).join(" or ")}, not ${repo}`,
      );
    }
    if (title === null) return errors;
    const name = `${repo} ${inline(title)}`.toLowerCase();
    const first = seen.get(name);
    if (first === undefined) seen.set(name, index);
    else errors.push(`proposals[${index}]: has the same title and repo as proposals[${first}]`);
    return errors;
  });
}

export function checkRetroReport(
  { output, repo }: RetroCheckRequest,
  { checkout, home }: RetroCheckDependencies,
): CheckedRetroReport {
  const { data, error } = parseJson(output);
  if (error !== undefined) return { kind: "invalid", errors: [error] };
  const checked = shape.safeParse(data);
  const errors = [
    ...(checked.success ? [] : zodErrors(checked.error)),
    ...leakErrors(data, { repoRoot: checkout, home }),
    ...namingErrors(data, repo),
  ];
  if (!checked.success || errors.length > 0) return { kind: "invalid", errors };
  const { summary } = checked.data;
  const proposals = checked.data.proposals.map((proposal) => ({
    ...proposal,
    repo: allowedRepo(proposal.repo, repo) ?? proposal.repo,
  }));
  return { kind: "valid", summary, proposals: ranked(proposals) };
}
