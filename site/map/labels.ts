export type LabelRow = { labels: string[]; meaning: string; appliedBy: string };

const PRIORITY_AND_SIZE_WRITERS =
  "to-spec, to-tickets or wayfinder on a goal; the retro run on a retro ticket and each proposal";

const TICKET_LABEL_WRITERS =
  "The implement run, from the ticket's plan; by hand, whoever opens the PR (the pr skill)";

export const LABELS_THAT_MOVE_NO_STATE: LabelRow[] = [
  {
    labels: ["impact:high", "impact:medium", "impact:low"],
    meaning: "Priority: how much a goal or a retro proposal improves the factory or the product",
    appliedBy: PRIORITY_AND_SIZE_WRITERS,
  },
  {
    labels: ["effort:S", "effort:M", "effort:L"],
    meaning: "Size: how much work a goal or a retro proposal takes",
    appliedBy: PRIORITY_AND_SIZE_WRITERS,
  },
  {
    labels: [
      "factory-aspect:autonomy",
      "factory-aspect:quality",
      "factory-aspect:reliability",
      "factory-aspect:speed",
      "factory-aspect:cost",
      "factory-aspect:security",
      "factory-aspect:legibility",
    ],
    meaning:
      "Factory aspect: each quality of the factory a goal improves; product work carries none",
    appliedBy: "to-spec, to-tickets or wayfinder on a goal; the retro run on a retro ticket",
  },
  {
    labels: ["wayfinder:map"],
    meaning: "The wayfinder map: the one issue that indexes a charted effort",
    appliedBy: "The wayfinder skill",
  },
  {
    labels: ["wayfinder:grilling", "wayfinder:research", "wayfinder:prototype", "wayfinder:task"],
    meaning:
      "A wayfinder ticket and how it resolves: a conversation, a research subagent, a rough artifact, or manual work that unblocks a decision; it never carries an agent:* label",
    appliedBy: "The wayfinder skill",
  },
  {
    labels: ["parked"],
    meaning: "Paused with the Terraform child (ADR-0013): no run reads it; humans leave it alone",
    appliedBy: "A human",
  },
  {
    labels: ["tech-debt"],
    meaning: "A hack an Excuse comment justified, one issue per hack",
    appliedBy: "The comment sweep (delete-comment), when it deletes an Excuse comment",
  },
  {
    labels: ["comment-ratchet"],
    meaning:
      "Lint rule ratchet: a PR that sweeps one file's comments and drops its lint baseline entry; its merge starts the next sweep",
    appliedBy: "The comment sweep, on the PR it opens",
  },
  {
    labels: ["retro"],
    meaning: "A retro ticket, or one of its proposals",
    appliedBy: "The retro run, on the ticket it files and each proposal's sub-issue",
  },
  {
    labels: ["sf:github"],
    meaning: "Provenance: the cloud factory handled the ticket",
    appliedBy: "The cloud explore run, with its verdict",
  },
  {
    labels: ["part-of-ticket:N"],
    meaning:
      "Ticket label: the PR is one of ticket N's PRs, and more are left after it; a check refuses a PR with no ticket label",
    appliedBy: TICKET_LABEL_WRITERS,
  },
  {
    labels: ["closes-ticket:N"],
    meaning:
      "Ticket label: the PR is ticket N's last or only PR; its merge closes ticket N, and the factory only merges a PR that has one",
    appliedBy: TICKET_LABEL_WRITERS,
  },
  {
    labels: ["factory-merged"],
    meaning:
      "The factory merged the PR, not a human; the merge step counts these PRs to pick its sample",
    appliedBy: "The merge step, on every PR it merges",
  },
  {
    labels: ["sample-me"],
    meaning:
      "A human sample: every tenth PR the factory merges in a repo, for a human to read after the merge; it never blocks or reverts anything",
    appliedBy: "The merge step, on every tenth factory merge; a human removes it once read",
  },
  {
    labels: ["agent:rebase"],
    meaning:
      "Rebase this PR onto its base now, without waiting for the morning rebase; the push starts a new review run on a PR carrying agent:review",
    appliedBy: "A human",
  },
  {
    labels: [
      "bug",
      "documentation",
      "duplicate",
      "enhancement",
      "good first issue",
      "help wanted",
      "invalid",
      "question",
      "accessibility",
    ],
    meaning: "GitHub's default labels: no run reads them",
    appliedBy: "A human",
  },
];
