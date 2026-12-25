import type { Gh } from "../gh.ts";

export type OpenIssue = {
  repo: string;
  number: number;
  title: string;
  labels: string[];
  state?: "open" | "closed";
};

export type Post = {
  endpoint: string;
  title: string;
  body: string;
  labels: string[];
  subIssueId: number | null;
  create: boolean;
};

export type GitHub = {
  gh: Gh;
  calls: string[][];
  posts: Post[];
  issues: OpenIssue[];
  hasTicket: boolean;
  lostRun: boolean;
  refusals: { asked: Request; error: string }[];
};

const REQUESTS = {
  "read the PR": (args: string[]) => args[0] === "pr" && args[1] === "view",
  "file an issue": (args: string[]) => /^repos\/.+\/issues$/.test(args[3] ?? ""),
  "link a sub-issue": (args: string[]) => args[3]?.endsWith("/sub_issues") ?? false,
};
export type Request = keyof typeof REQUESTS;

const PR = {
  number: 9,
  title: "Poll skips closed issues (#7)",
  body: "Closes #7",
  url: "https://github.com/owner/child/pull/9",
  state: "MERGED",
  mergedAt: "2026-12-23T15:00:00Z",
  closedAt: "2026-12-23T15:00:00Z",
  headRefName: "poll-skips-closed",
  commits: [],
  comments: [],
};

const TICKET = {
  number: 7,
  title: "Poll skips closed issues",
  body: "What to build",
  state: "CLOSED",
  labels: { nodes: [] },
  userContentEdits: { nodes: [] },
  parent: null,
  subIssues: { nodes: [] },
  blockedBy: { nodes: [] },
  blocking: { nodes: [] },
};

const ARTIFACTS = [
  { id: 51, name: "run-explore-7-1-1", expired: false, runId: 1 },
  { id: 52, name: "run-implement-7-2-1", expired: false, runId: 2 },
  { id: 53, name: "run-review-9-3-1", expired: false, runId: 3 },
];

const fieldsOf = (args: string[], key: string): string[] =>
  args
    .filter((a, i) => ["-f", "-F"].includes(args[i - 1] ?? "") && a.startsWith(`${key}=`))
    .map((a) => a.slice(key.length + 1));

const lines = (items: readonly unknown[]): string => items.map((i) => JSON.stringify(i)).join("\n");

function answerRead(github: GitHub, args: string[]): string {
  const [command, action = ""] = args;
  if (command === "pr" && action === "view") {
    return JSON.stringify({
      ...PR,
      closingIssuesReferences: github.hasTicket ? [{ number: TICKET.number }] : [],
    });
  }
  if (command === "pr" && action === "diff") return "diff --git a/x b/x\n";
  if (command === "run" && action === "list") return "[]";
  if (command === "run" && action === "download") return "";
  if (action === "graphql") return JSON.stringify({ data: { repository: { issue: TICKET } } });
  if (/\/issues\/\d+\/timeline$|\/pulls\/\d+\/comments$/.test(action)) return "";
  if (action.includes("/actions/artifacts")) {
    return lines(
      ARTIFACTS.map((a, i) => (github.lostRun && i === 1 ? { ...a, expired: true } : a)),
    );
  }
  const list = /^repos\/(.+)\/issues\?state=open&labels=retro&/.exec(action);
  if (!list) throw new Error(`the fake GitHub does not know: gh ${args.join(" ")}`);
  return lines(
    github.issues
      .filter((i) => i.repo === list[1] && i.state !== "closed")
      .map(({ number, title, labels }) => ({
        id: number * 10,
        number,
        url: `https://github.com/${list[1]}/issues/${number}`,
        title,
        labels,
      })),
  );
}

function answerPost(github: GitHub, args: string[], create: boolean): string {
  const endpoint = args[3] ?? "";
  const number = 100 + github.posts.filter((p) => p.endpoint.endsWith("/issues")).length;
  const [subIssueId] = fieldsOf(args, "sub_issue_id").map(Number);
  github.posts.push({
    endpoint,
    title: fieldsOf(args, "title")[0] ?? "",
    body: fieldsOf(args, "body")[0] ?? "",
    labels: fieldsOf(args, "labels[]"),
    subIssueId: subIssueId ?? null,
    create,
  });
  const url = `https://github.com/${endpoint.slice("repos/".length)}`;
  if (endpoint.endsWith("/issues")) {
    return JSON.stringify({ id: number * 10, number, url: `${url}/${number}` });
  }
  return JSON.stringify(
    endpoint.endsWith("/comments") ? { url: url.replace("/comments", "#issuecomment-1") } : {},
  );
}

export function fakeGitHub(): GitHub {
  const github: GitHub = {
    gh(args, { create = false } = {}) {
      github.calls.push(args);
      const refusal = github.refusals.find((r) => REQUESTS[r.asked](args));
      if (refusal) throw new Error(refusal.error);
      return args[1] === "-X" ? answerPost(github, args, create) : answerRead(github, args);
    },
    calls: [],
    posts: [],
    issues: [],
    hasTicket: true,
    lostRun: false,
    refusals: [],
  };
  return github;
}
