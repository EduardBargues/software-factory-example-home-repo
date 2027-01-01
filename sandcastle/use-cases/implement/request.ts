export type ImplementRequest =
  | { kind: "dry-run" | "post"; ticket: number; repo: string | null }
  | { kind: "refused"; reason: string };

export const REPO = /^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/;

export const isTicketNumber = (text: string): boolean =>
  /^[1-9]\d*$/.test(text) && Number.isSafeInteger(Number(text));

export const refused = (reason: string): { kind: "refused"; reason: string } => ({
  kind: "refused",
  reason,
});

export function readImplementRequest(args: readonly string[]): ImplementRequest {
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
