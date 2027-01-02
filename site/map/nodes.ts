export type MapNode = {
  id: string;
  name: string;
  column: number;
  row: number;
  labels: string[];
  skill: string;
  brakes: string[];
  gates: string[];
  exits: string[];
  terms: string[];
  adrs: number[];
  cloudSkips?: string;
};

export type Panel = Omit<MapNode, "column" | "row">;

export type Edge = { from: string; to: string; label?: string };

export const HUMAN_REVIEW = "Human review";
export const READ_ONLY = "Read-only: explore reads the code to trace a bug and never runs it";
export const ALREADY_BUILT = "already-built: the run closes the ticket as completed";
export const GRILL_IN_SLACK = "A human applies agent:grill-with-docs to grill it in Slack";
export const HUMAN_IMPLEMENTS = "A human who judges it safe applies agent:implement by hand";
export const PROTECTED_PATH =
  "Protected path: a change naming one under Where doesn't advance; a human builds it";
export const AUTOMATED_REVIEW =
  "Automated review: standards (CODING_STANDARDS.md), spec, security and impact";
export const STAYS_DRAFT = "changes-required: the PR stays a draft";
export const GRILLING_SKILL = "grilling, then to-spec and to-tickets (run by the grill-bot)";
export const MUTATION_REASON =
  "A file scored below its mutation baseline needs a reason in the PR body";
export const GRILL_BOT_POLLS =
  "The grill-bot polls for agent:grill-with-docs and swaps it for grilling:active when the session opens";
export const THREAD_QUIZ =
  "The user confirms the spec's seams and answers the ticket breakdown quiz, in the thread";
export const FRONTIER_EMPTY =
  "The frontier is empty: the spec lands on the issue and the tickets become its sub-issues";
export const CI_CHECKS_TESTS =
  "Automated check: tests / gaps fails on an unanswered test gap or a PR over 1.8 times the grading budget";
export const CI_CHECKS_LINKS = "Automated check: ticket links refuses a PR without a ticket label";
export const CI_CHECKS_BRAKES = "Automated check: the brakes CI job";
export const TICKET_WRITERS =
  "none: a person, a retro or the grill-bot's to-tickets writes the ticket";
export const A_HUMAN = "none: a human";
export const TICKET_WAITS = "A stop: the ticket waits for a human";
export const PR_WAITS = "A stop: the PR waits for a human";
const TASK_RUN_ADRS = [2, 3, 7, 14, 15];
const LABELER_GATE =
  "Authorize the labeler: only a triage-role-or-above collaborator starts the run";
const PUSH_CHECK = "Automated check: protected-paths and brake-settings before the push";
const EXPLORE_RETRO = "The explore workflow's retro job reviews the ticket writing";

export const CLOUD_NODES: MapNode[] = [
  {
    id: "drafted",
    name: "Drafted",
    column: 0,
    row: 0,
    labels: [],
    skill: TICKET_WRITERS,
    brakes: [],
    gates: ["Only a human applies agent:explore; no triage labels come first"],
    exits: ["A human applies agent:explore, which starts the cycle"],
    terms: ["Ticket", "Goal", "Milestone", "Label (agent:*)", "Trigger"],
    adrs: [1, 4, 13, 20],
  },
  {
    id: "explore",
    name: "Explore",
    column: 1,
    row: 0,
    labels: ["agent:explore", "verdict:already-built"],
    skill: "explore",
    brakes: ["Automated check: the explore report's fields are validated before it is posted"],
    gates: [
      LABELER_GATE,
      "Open blockers: the run skips the ticket and comments; re-apply agent:explore once they close",
      "sf:local: the ticket belongs to the local factory, so the cloud run skips it silently",
      READ_ONLY,
      "Readiness: explore judges the ticket against the ticket-quality bar",
    ],
    exits: ["A verdict comment: easy-call, needs-a-human or blocked", ALREADY_BUILT],
    terms: ["Task", "Run", "Verdict", "Task skill", "Task prompt", "Two-way door / one-way door"],
    adrs: [...TASK_RUN_ADRS, 6, 20, 28, 29],
  },
  {
    id: "easy-call",
    name: "Easy call",
    column: 2,
    row: 0,
    labels: ["verdict:easy-call"],
    skill: "explore",
    brakes: [],
    gates: [
      PROTECTED_PATH,
      "A one-way door the explore report gives easy-call counts as approved, unless the PR body says not approved",
    ],
    exits: ["The factory applies agent:implement"],
    terms: ["Verdict", "Accelerator", "Two-way door / one-way door"],
    adrs: [17, 25],
  },
  {
    id: "needs-a-human",
    name: "Needs a human",
    column: 2,
    row: 2,
    labels: ["verdict:needs-a-human"],
    skill: "explore",
    brakes: [],
    gates: [],
    exits: [TICKET_WAITS, GRILL_IN_SLACK, HUMAN_IMPLEMENTS, EXPLORE_RETRO],
    terms: ["Verdict", "Stop", "Retro (/retro)"],
    adrs: [5, 16],
  },
  {
    id: "blocked",
    name: "Blocked",
    column: 2,
    row: 1,
    labels: ["verdict:blocked"],
    skill: "explore",
    brakes: [],
    gates: [],
    exits: [
      "A human supplies the missing information or clears the blocker, then re-applies agent:explore",
      EXPLORE_RETRO,
    ],
    terms: ["Verdict", "Retro (/retro)"],
    adrs: [4, 16],
  },
  {
    id: "grilling",
    name: "Grilling",
    column: 2,
    row: 3,
    labels: ["agent:grill-with-docs", "grilling:active"],
    skill: GRILLING_SKILL,
    brakes: [],
    gates: [GRILL_BOT_POLLS, THREAD_QUIZ],
    exits: [FRONTIER_EMPTY, "The new tickets start drafted; the bot applies no agent:* label"],
    terms: ["Grilling session", "Grill-bot", "Frontier (grilling)"],
    adrs: [4, 5, 13, 14, 20],
  },
  {
    id: "implement",
    name: "Implement",
    column: 3,
    row: 0,
    labels: ["agent:implement"],
    skill: "implement",
    brakes: ["Automated check: the pre-commit hook runs the brakes on every commit", PUSH_CHECK],
    gates: [
      LABELER_GATE,
      "Open blockers: the run skips the ticket and comments",
      "sf:local: the cloud run skips the local factory's ticket",
    ],
    exits: [
      "A draft PR, linked to the ticket's plan when it ships in several PRs",
      "The factory applies agent:review",
    ],
    terms: ["Brake", "Automated check", "Brake settings", "Plan", "Skeleton", "Scenario"],
    adrs: [...TASK_RUN_ADRS, 11, 18, 26],
  },
  {
    id: "draft-pr",
    name: "Draft PR",
    column: 4,
    row: 0,
    labels: [],
    skill: "none: plain CI",
    brakes: [CI_CHECKS_BRAKES, CI_CHECKS_TESTS, CI_CHECKS_LINKS],
    gates: [MUTATION_REASON],
    exits: ["agent:review starts the review run"],
    terms: [
      "Draft PR",
      "Ticket label",
      "Grading",
      "Grading budget",
      "Test gap",
      "Mutation baseline",
    ],
    adrs: [21, 26, 27, 30],
  },
  {
    id: "in-review",
    name: "In review",
    column: 5,
    row: 0,
    labels: ["agent:review"],
    skill: "review",
    brakes: [AUTOMATED_REVIEW, PUSH_CHECK],
    gates: [LABELER_GATE, "sf:local: the cloud run skips the local factory's PR"],
    exits: [
      "good-as-is or fixed on a two-way or approved door with a small blast radius: the merge job",
      "good-as-is or fixed on a one-way door no human approved, or a blast radius that isn't small: ready for human review",
      STAYS_DRAFT,
    ],
    terms: [
      "In review",
      "Review verdict",
      "Automated review",
      "Coding standard (CODING_STANDARDS.md)",
    ],
    adrs: [...TASK_RUN_ADRS, 11, 17, 18],
  },
  {
    id: "ready-for-human-review",
    name: "Ready for human review",
    column: 6,
    row: 1,
    labels: [],
    skill: A_HUMAN,
    brakes: [HUMAN_REVIEW],
    gates: [],
    exits: ["A human merges or closes the PR"],
    terms: ["Ready for human review", HUMAN_REVIEW, "Two-way door / one-way door"],
    adrs: [17, 25],
  },
  {
    id: "changes-required",
    name: "Changes required",
    column: 6,
    row: 2,
    labels: ["review:changes-required"],
    skill: A_HUMAN,
    brakes: [HUMAN_REVIEW],
    gates: [],
    exits: [PR_WAITS, "A human pushes a fix or re-applies agent:review, or closes it"],
    terms: ["Changes required", "Review verdict", "Stop"],
    adrs: [17],
  },
  {
    id: "merge",
    name: "Merge",
    column: 7,
    row: 0,
    labels: [],
    skill: "none: plain code (the merge job)",
    brakes: ["Automated check: brakes and tests / gaps must pass, waiting up to 30 minutes"],
    gates: [
      "Squash-merges only a good-as-is or fixed PR whose door is two-way or approved and whose blast radius is small, that touches no protected path and whose tests were graded",
      "The door and blast radius come from a trusted explore report on the closes-ticket:N ticket; a PR with no closes-ticket:N label waits for a human",
    ],
    exits: [
      "A PR the merge job doesn't merge gets a comment saying why and waits for a human",
      "The factory closes every ticket a closes-ticket:N label names",
      "The mutation baseline of every file its grading scored whole is set from it",
      "The close job ticks the PR's item in the plan and re-applies agent:implement while items remain",
    ],
    terms: ["Ticket label", "Plan", "Mutation baseline", "Mutation score"],
    adrs: [17, 21, 25, 26, 27, 30],
  },
  {
    id: "retro",
    name: "Retro",
    column: 8,
    row: 0,
    labels: [],
    skill: "retro",
    brakes: [],
    gates: [
      "Runs when the ticket's last PR is merged or closed, or when explore says needs-a-human or blocked",
      "After a PR, only for an agent/implement/ branch of the repo without sf:local",
    ],
    exits: [
      "A retro ticket with a sub-issue for each proposal worth building",
      "After a PR: the merged code's coverage is scored and the ticket record is written",
    ],
    terms: ["Retro (/retro)", "Ticket record", "Stop", "Out-of-scope record"],
    adrs: [15, 16, 24],
  },
];

export const CLOUD_EDGES: Edge[] = [
  { from: "drafted", to: "explore" },
  { from: "explore", to: "easy-call" },
  { from: "explore", to: "needs-a-human" },
  { from: "explore", to: "blocked" },
  { from: "blocked", to: "explore", label: "blockers clear" },
  { from: "needs-a-human", to: "grilling" },
  { from: "needs-a-human", to: "implement", label: "human" },
  { from: "grilling", to: "drafted", label: "new tickets" },
  { from: "easy-call", to: "implement" },
  { from: "implement", to: "draft-pr" },
  { from: "draft-pr", to: "in-review" },
  { from: "in-review", to: "merge", label: "two-way or approved door, small blast radius" },
  { from: "in-review", to: "ready-for-human-review" },
  { from: "in-review", to: "changes-required" },
  { from: "changes-required", to: "in-review", label: "agent:review" },
  { from: "ready-for-human-review", to: "merge", label: "human" },
  { from: "merge", to: "retro" },
];

export const RELEASE: Panel = {
  id: "release",
  name: "Hub release to v0",
  labels: [],
  skill: "none: the release job in the hub's ci.yml",
  brakes: ["Automated check: the brakes job on the push to main"],
  gates: [
    "v0 moves only while its commit is still the tip of main",
    "Home repo PRs stay a human's to merge, or a session handed that merge, never one touching brakes, workflows or a one-way door",
  ],
  exits: [
    "Every child picks up the hub's workflows, actions, task prompts, shared skills and local factory engine at v0",
    "The local factory pulls the engine into its per-ref cache",
  ],
  terms: ["Release", "Home repo", "Shared skill", "Shared check", "Local factory engine"],
  adrs: [1, 2, 3, 7, 19, 25],
};
