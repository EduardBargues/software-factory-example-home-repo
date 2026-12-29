export type ExploreRequest =
  | { kind: "dry-run" | "post"; ticket: number; repo: string | null }
  | { kind: "refused"; reason: string };

export type ExploreStepRequest =
  | { kind: "schema" }
  | { kind: "stage"; ticket: number; repo: string }
  | { kind: "post" | "hand-off"; ticket: number; repo: string; reportFile: string }
  | { kind: "refused"; reason: string };

export type AcceptedExploreStep = Exclude<ExploreStepRequest, { kind: "refused" }>;

const STEP_USAGE =
  "usage: cloud.ts explore schema | stage <ticket> <owner/name> | post <ticket> <owner/name> <report-file> | hand-off <ticket> <owner/name> <report-file>";

const REPO = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;

const isTicketNumber = (text: string): boolean =>
  /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text));

const refused = (reason: string): { kind: "refused"; reason: string } => ({
  kind: "refused",
  reason,
});

export function readExploreRequest(args: readonly string[]): ExploreRequest {
  const tickets: string[] = [];
  const repos: string[] = [];
  const flags = new Set<string>();
  const left = args.values();
  for (const arg of left) {
    if (arg === "--post" || arg === "--dry-run") flags.add(arg);
    else if (arg === "--repo") {
      const repo = left.next().value;
      if (!repo) return refused("--repo needs an owner/name");
      if (!REPO.test(repo)) return refused(`--repo needs an owner/name, not ${repo}`);
      repos.push(repo);
    } else if (!/^\d+$/.test(arg)) return refused(`unknown argument: ${arg}`);
    else if (!isTicketNumber(arg)) return refused(`${arg} is not a ticket number`);
    else tickets.push(arg);
  }
  const [ticket] = tickets;
  if (ticket === undefined) return refused("no ticket number given");
  if (tickets.length > 1) return refused(`several tickets given: ${tickets.join(" and ")}`);
  if (repos.length > 1) return refused(`several repos given: ${repos.join(" and ")}`);
  if (flags.size > 1) return refused("--post and --dry-run can't be used together");
  const kind = flags.has("--post") ? "post" : "dry-run";
  return { kind, ticket: Number(ticket), repo: repos[0] ?? null };
}

type StepReader = { takes: number; read: (args: string[]) => ExploreStepRequest };

type AboutTicket = { ticket: number; repo: string };

function readTicket(
  args: string[],
  step: (about: AboutTicket) => AcceptedExploreStep,
): ExploreStepRequest {
  const [ticket, repo] = args as [string, string];
  if (!isTicketNumber(ticket)) return refused(`${ticket} is not a ticket number`);
  if (!REPO.test(repo)) return refused(`${repo} is not an owner/name`);
  return step({ ticket: Number(ticket), repo });
}

const withReport = (kind: "post" | "hand-off"): StepReader => ({
  takes: 3,
  read(args) {
    const [, , reportFile] = args as [string, string, string];
    return readTicket(args, (about) => ({ kind, ...about, reportFile }));
  },
});

const STEP_READERS = new Map<string, StepReader>([
  ["schema", { takes: 0, read: () => ({ kind: "schema" }) }],
  [
    "stage",
    { takes: 2, read: (args) => readTicket(args, (about) => ({ kind: "stage", ...about })) },
  ],
  ["post", withReport("post")],
  ["hand-off", withReport("hand-off")],
]);

function readStep([step, ...args]: readonly string[]): ExploreStepRequest {
  if (!step) return refused("no step given");
  const reader = STEP_READERS.get(step);
  if (!reader) return refused(`unknown step: ${step}`);
  if (args.length !== reader.takes) {
    return refused(`${step} takes ${reader.takes} arguments, not ${args.length}`);
  }
  if (args.some((arg) => !arg.trim())) return refused(`${step} was given an empty argument`);
  return reader.read(args);
}

export function readExploreStep(args: readonly string[]): ExploreStepRequest {
  const step = readStep(args);
  return step.kind === "refused" ? refused(`${step.reason}\n${STEP_USAGE}`) : step;
}
