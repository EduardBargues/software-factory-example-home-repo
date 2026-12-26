import type { Verdict } from "../explore-report.ts";

export { explore, ticketFrom } from "./explore.ts";

export type TicketRef = { repo: string; number: number };

export type AgentRequest = {
  prompt: string;
  model: string;
  allowedTools: readonly string[];
  jsonSchema: string;
};

export type Dependencies = {
  github: typeof fetch;
  claude: (request: AgentRequest) => Promise<string>;
  checkout: string;
  supportedRepos: readonly [string, ...string[]];
  now: () => Date;
};

export type Refusal =
  | { reason: "unsupported-repo"; supported: readonly string[] }
  | { reason: "ticket-not-found" }
  | { reason: "ticket-closed" }
  | { reason: "open-blockers"; blockers: readonly TicketRef[] }
  | { reason: "owned-by-local-factory" };

export type Failure =
  | { reason: "invalid-report"; errors: readonly string[] }
  | { reason: "github-failed"; error: string }
  | { reason: "claude-failed"; error: string };

export type Exploration =
  | { result: "explored"; verdict: Verdict }
  | { result: "refused"; refusal: Refusal }
  | { result: "failed"; failure: Failure };

export type Explore = (ticket: TicketRef, dependencies: Dependencies) => Promise<Exploration>;

export type TicketFrom = (event: unknown) => TicketRef;
