export type Adr = {
  number: number;
  file: string;
  title: string;
  supersededBy?: number;
};

export const ADRS: Adr[] = [
  {
    number: 1,
    file: "0001-multi-repo-home-repo-topology.md",
    title: "Multi-repo factory with a home-repo hub",
  },
  {
    number: 2,
    file: "0002-skills-runtime-checkout.md",
    title: "Shared skills: home-repo source of truth, runtime checkout in child CI",
  },
  {
    number: 3,
    file: "0003-centralized-reusable-workflows.md",
    title: "Centralize shared factory CI in the home repo (reusable workflows + composite actions)",
  },
  {
    number: 4,
    file: "0004-cross-repo-ticketing.md",
    title:
      "Cross-repo ticketing: app-repo-centric, native sub-issues + dependencies, no orchestrator",
  },
  {
    number: 5,
    file: "0005-slack-grilling-escalation.md",
    title:
      "Escalation via Slack grilling: an always-on Fargate bot running grill → to-spec → to-tickets",
  },
  {
    number: 6,
    file: "0006-local-cloud-explore-coexistence-owner-axis.md",
    title: "Local/cloud explore coexistence via an owner-label axis",
  },
  {
    number: 7,
    file: "0007-hub-owned-per-stack-task-prompts.md",
    title: "Hub-owned, per-stack task prompts",
  },
  {
    number: 8,
    file: "0008-local-write-back-sandbox-host-split.md",
    title: "Local write-back: brakes inside the sandbox, git on the host",
  },
  {
    number: 9,
    file: "0009-local-runner-hub-pull-at-ref.md",
    title: "Local factory engine: hub-owned, pulled at a moving tag",
  },
  {
    number: 10,
    file: "0010-local-factory-super-thin-seed.md",
    title: "Local factory: a super-thin seed, everything else pulled",
  },
  {
    number: 11,
    file: "0011-code-comments-are-banned.md",
    title: "Code comments are banned; enforced by a Shared check with a Lint baseline",
  },
  {
    number: 12,
    file: "0012-local-implement-sandbox-provisioning-and-stable-caches.md",
    title:
      "Local implement sandbox: provision before the agent, mount stable caches and one ancestor file",
  },
  {
    number: 13,
    file: "0013-terraform-child-parked.md",
    title: "The Terraform child repo is parked",
  },
  {
    number: 14,
    file: "0014-subscription-token-claude-credential.md",
    title: "Cloud agent runs use a subscription token by default",
  },
  {
    number: 15,
    file: "0015-run-retention.md",
    title: "Cloud runs are kept as redacted artifacts for 30 days",
  },
  {
    number: 16,
    file: "0016-retro-is-a-factory-task.md",
    title: "Retro is a factory task with a ranked report",
  },
  {
    number: 17,
    file: "0017-factory-merges-reviewed-two-way-doors.md",
    title:
      "The factory merges small-blast-radius two-way-door PRs whose review verdict is good-as-is or fixed",
  },
  {
    number: 18,
    file: "0018-tests-drive-modules-through-one-seam.md",
    title: "Tests drive each deep module only through its interface",
  },
  {
    number: 19,
    file: "0019-merging-to-hub-main-releases-it.md",
    title: "Merging to the hub's main releases it",
  },
  {
    number: 20,
    file: "0020-no-triage-labels.md",
    title: "The factory adopts no triage labels",
  },
  {
    number: 21,
    file: "0021-mutation-score-measures-tests.md",
    title: "The mutation score measures how good the tests are",
  },
  {
    number: 22,
    file: "0022-one-way-doors-arrive-in-a-pr-stack.md",
    title: "A one-way door reaches the human in a PR stack",
    supersededBy: 25,
  },
  {
    number: 23,
    file: "0023-the-engine-is-one-app.md",
    title: "The engine is one app with independent use cases",
  },
  {
    number: 24,
    file: "0024-ticket-records-measure-the-factory.md",
    title: "A ticket record measures each finished ticket",
  },
  {
    number: 25,
    file: "0025-one-way-doors-are-approved-before-they-are-built.md",
    title: "One-way doors are approved before they are built",
  },
  {
    number: 26,
    file: "0026-a-ticket-ships-in-prs-that-fit-the-grading-budget.md",
    title: "A ticket ships in PRs that fit the grading budget",
  },
  {
    number: 27,
    file: "0027-a-pr-cant-lower-a-touched-files-mutation-score.md",
    title: "A PR can't lower the mutation score of a file it touches",
  },
  {
    number: 28,
    file: "0028-explore-reads-code-and-never-runs-it.md",
    title: "Factory explore checks a bug by reading the code, and never runs it",
  },
  {
    number: 29,
    file: "0029-explore-closes-an-already-built-ticket.md",
    title: "Explore closes a ticket whose behaviour already exists",
  },
  {
    number: 30,
    file: "0030-a-pr-names-its-ticket-by-label.md",
    title: "A PR names its ticket through a label, never a closing keyword",
  },
  {
    number: 31,
    file: "0031-the-local-factory-runs-afk-tasks.md",
    title: "The local factory runs AFK tasks",
  },
];
