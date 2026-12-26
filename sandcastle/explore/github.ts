import { Octokit } from "@octokit/rest";
import type { TicketRef } from "./interface.ts";

export type Ticket = { title: string; body: string; open: boolean; labels: string[] };

export type ListedTicket = {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED";
  closedAt: string | null;
  body: string | null;
};

export class GithubError extends Error {
  readonly status: number | undefined;

  constructor(status: number | undefined, message: string) {
    super(status === undefined ? message : `${status} ${message}`);
    this.status = status;
  }
}

export type Github = {
  ticket: () => Promise<Ticket | undefined>;
  openBlockers: () => Promise<TicketRef[]>;
  repoTickets: (closedSince: Date) => Promise<ListedTicket[]>;
  comment: (body: string) => Promise<void>;
  addLabels: (labels: string[]) => Promise<string[]>;
  removeLabel: (name: string) => Promise<void>;
};

const nameOf = (label: string | { name?: string }): string =>
  typeof label === "string" ? label : (label.name ?? "");

const repoOf = (apiUrl: string): string => apiUrl.split("/").slice(-2).join("/");

export function githubFor(ref: TicketRef, fetch: typeof globalThis.fetch): Github {
  const octokit = new Octokit({ request: { fetch } });
  octokit.hook.error("request", (error) => {
    throw new GithubError("response" in error ? error.response?.status : undefined, error.message);
  });
  const [owner = "", repo = ""] = ref.repo.split("/");
  const inRepo = { owner, repo };
  const onTicket = { ...inRepo, issue_number: ref.number };

  const listed = async (query: { state: "open" | "closed"; since?: string }) => {
    const issues = await octokit.paginate(octokit.rest.issues.listForRepo, {
      ...inRepo,
      ...query,
      per_page: 100,
    });
    return issues
      .filter((issue) => !issue.pull_request)
      .map(
        (issue): ListedTicket => ({
          number: issue.number,
          title: issue.title,
          state: query.state === "open" ? "OPEN" : "CLOSED",
          closedAt: issue.closed_at,
          body: issue.body ?? null,
        }),
      );
  };

  return {
    async ticket() {
      const found = await octokit.rest.issues.get(onTicket).catch((error: unknown) => {
        if (error instanceof GithubError && error.status === 404) return undefined;
        throw error;
      });
      if (!found) return undefined;
      const { data } = found;
      return {
        title: data.title,
        body: data.body ?? "",
        open: data.state === "open",
        labels: data.labels.map(nameOf),
      };
    },
    async openBlockers() {
      const blockers = await octokit.paginate(octokit.rest.issues.listDependenciesBlockedBy, {
        ...onTicket,
        per_page: 100,
      });
      return blockers
        .filter((blocker) => blocker.state === "open")
        .map((blocker) => ({ repo: repoOf(blocker.repository_url), number: blocker.number }));
    },
    async repoTickets(closedSince) {
      const open = await listed({ state: "open" });
      const closed = await listed({ state: "closed", since: closedSince.toISOString() });
      return [...open, ...closed];
    },
    async comment(body) {
      await octokit.rest.issues.createComment({ ...onTicket, body });
    },
    async addLabels(labels) {
      const { data } = await octokit.rest.issues.addLabels({ ...onTicket, labels });
      return data.map(nameOf);
    },
    async removeLabel(name) {
      await octokit.rest.issues.removeLabel({ ...onTicket, name });
    },
  };
}
