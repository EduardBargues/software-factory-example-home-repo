import type { TestContext } from "node:test";
import { checkTicketLinks, closeLinkedTickets } from "../../interface.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeGithub, FakeIssue } from "../fakes/github.ts";

const REPO = "acme/shop";
const NUMBER = 9;

export type LabelledPr = {
  github: FakeGithub;
  ticket: (number: number, change?: Partial<FakeIssue>) => FakeIssue;
  check: (number?: number) => ReturnType<typeof checkTicketLinks>;
  close: (number?: number) => ReturnType<typeof closeLinkedTickets>;
};

export function aPrLabelled(t: TestContext, labels: string[], { merged = true } = {}): LabelledPr {
  const pull = { number: NUMBER, branch: "feature", state: "closed" as const, merged, labels };
  const repository = {
    pulls: [{ ...pull, closedAt: "2027-01-01T00:00:00Z" }],
    artifacts: [],
    workflows: [],
    workflowRuns: [],
    branches: {},
  };
  const github = fakeGithub(t, ["GET issue", "PATCH issue"], { repository });
  const pr = newIssue({ repo: REPO, number: NUMBER, title: "Poll", isPullRequest: true });
  github.issues.push(pr);
  const dependencies = { github: github.fetch };
  return {
    github,
    ticket(number, change = {}) {
      const issue = newIssue({ repo: REPO, number, title: `Ticket ${number}`, ...change });
      github.issues.push(issue);
      return issue;
    },
    check: (number = NUMBER) => checkTicketLinks({ repo: REPO, number }, dependencies),
    close: (number = NUMBER) => closeLinkedTickets({ repo: REPO, number }, dependencies),
  };
}
