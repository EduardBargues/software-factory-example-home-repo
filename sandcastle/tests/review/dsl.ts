import type { TestContext } from "node:test";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkReviewWork, prepareReview, publishReview } from "../../interface.ts";
import type { PreparedReview, ReviewAgentRun, ReviewEnd } from "../../interface.ts";
import { fakeGh } from "../fakes/gh.ts";
import type { FakeGh } from "../fakes/gh.ts";
import { gitServerAskingForALogin } from "../fakes/git-server.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeGithub, FakeIssue } from "../fakes/github.ts";
import type { FakeRepo } from "../fakes/github-repo.ts";

export const PR = { repo: "acme/shop", number: 9 };
export const BRANCH = "agent/implement/issue-7";
export const HOME = "/srv/dev";
export const RUN_URL = "https://github.com/acme/shop/actions/runs/5";
export const TICKET = {
  repo: "acme/shop",
  number: 7,
  title: "Poll each repo once",
  body: "Once.",
  authorAssociation: "OWNER",
};

type Files = Record<string, string>;

type Report = {
  fixed: { path: string; note: string }[];
  left: { kind: string; path: string | null; note: string }[];
  spec: { criteria: { criterion: string; met: boolean; evidence: string }[] };
  verdict: { reason: string };
};

const MET = { criterion: "Each repo is polled once", met: true, evidence: "new scenario" };

export const FIX = { path: "src/poll.py:3", note: "extracted the dedup into a helper" };

export const report = (changes: Partial<Report> = {}): string =>
  JSON.stringify({
    fixed: [],
    left: [],
    spec: { criteria: [MET] },
    verdict: { reason: "no findings" },
    ...changes,
  });

type Pull = FakeRepo["pulls"][number];

export type Shop = {
  github: FakeGithub;
  fetch: typeof fetch;
  gh: FakeGh;
  repository: FakeRepo;
  pull: Pull;
  comments: string[];
  labels: () => string[];
  checkout: string;
  head: string;
  git: (...args: string[]) => string;
  commit: (branch: string, files: Files) => string;
  pushed: (branch?: string) => string;
  someonePushes: (branch?: string) => void;
  askForALogin: () => Promise<void>;
  refusePushes: () => void;
  refuse: (request: RegExp) => void;
  dropOnce: (request: RegExp) => void;
  staged: (file: string) => string;
};

type Ticket = Pick<FakeIssue, "repo" | "number" | "title"> & Partial<FakeIssue>;

type Linked = { closes?: Ticket[]; partOf?: Ticket[] };

let builtRepos: { folder: string; head: string } | undefined;

export function aShopWithAPr(
  t: TestContext,
  { closes = [TICKET], partOf = [], ...change }: Partial<Pull> & Linked = {},
): Shop {
  const root = mkdtempSync(join(tmpdir(), "review-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pull: Pull = {
    number: PR.number,
    branch: BRANCH,
    state: "open",
    closedAt: null,
    merged: false,
    title: "Poll once",
    body: "The poll skips repeats.",
    draft: true,
    ...change,
  };
  const repository: FakeRepo = {
    name: PR.repo,
    pulls: [pull],
    artifacts: [],
    workflows: [],
    workflowRuns: [],
    branches: {},
  };
  const github = fakeGithub(
    t,
    [
      "GET issue",
      "GET issue/comments",
      "POST issue/comments",
      "POST issue/labels",
      "DELETE issue/labels",
    ],
    { repository },
  );
  const gh = fakeGh(t, PR.repo);
  const issue = newIssue({ ...PR, title: "Poll once", isPullRequest: true });
  issue.labels = [
    "agent:review",
    ...(pull.labels ?? []),
    ...closes.map(({ number }) => `closes-ticket:${number}`),
    ...partOf.map(({ number }) => `part-of-ticket:${number}`),
  ];
  Object.defineProperty(pull, "labels", { get: () => issue.labels });
  github.issues.push(issue, ...[...closes, ...partOf].map(newIssue));

  for (const name of Object.keys(process.env)) {
    if (name.startsWith("GIT_")) delete process.env[name];
  }
  const ssh = join(root, "ssh");
  const only = '[ "$1" = "git@github.com" ] || { echo "unknown host $1" >&2; exit 255; }';
  writeFileSync(ssh, `#!/bin/sh\n${only}\nshift\ncd "${root}" && eval "$*"\n`, { mode: 0o755 });
  Object.assign(process.env, {
    GIT_SSH_COMMAND: ssh,
    GIT_SSH_VARIANT: "simple",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_TERMINAL_PROMPT: "0",
  });

  const origin = join(root, "acme", "shop.git");
  const checkout = join(root, "shop");
  const { PATH } = process.env;
  const gitIn = (folder: string, ...args: string[]): string => {
    const env = { ...process.env, PATH };
    return execFileSync("git", args, { cwd: folder, encoding: "utf8", stdio: "pipe", env }).trim();
  };
  const git = (...args: string[]) => gitIn(checkout, ...args);
  const commitIn = (folder: string, files: Files): string => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, name)), { recursive: true });
      writeFileSync(join(folder, name), text);
    }
    gitIn(folder, "add", "--all");
    gitIn(folder, "commit", "--quiet", "--message", "change");
    return gitIn(folder, "rev-parse", "HEAD");
  };
  const buildRepos = (): string => {
    mkdirSync(origin, { recursive: true });
    gitIn(origin, "init", "--quiet", "--bare", "--template=", "--initial-branch", "main");
    gitIn(origin, "config", "receive.autoGc", "false");
    gitIn(root, "clone", "--quiet", "--template=", "git@github.com:acme/shop.git", checkout);
    git("config", "user.name", "t");
    git("config", "user.email", "t@example.invalid");
    git("config", "maintenance.auto", "false");
    git("checkout", "--quiet", "-B", "main");
    commitIn(checkout, {
      ".gitignore": ".factory/\n.sandcastle/\n",
      "pyproject.toml": "[tool.mypy]\nstrict = true\n",
    });
    git("checkout", "--quiet", "-b", BRANCH);
    const made = commitIn(checkout, { "src/poll.py": "poll()\n" });
    git("checkout", "--quiet", "main");
    commitIn(checkout, { "src/later.py": "later()\n" });
    git("push", "--quiet", "origin", "main", BRANCH);
    git("checkout", "--quiet", BRANCH);
    return made;
  };
  if (builtRepos) {
    cpSync(builtRepos.folder, root, { recursive: true });
  } else {
    const made = buildRepos();
    const folder = mkdtempSync(join(tmpdir(), "review-built-"));
    process.once("exit", () => rmSync(folder, { recursive: true, force: true }));
    cpSync(root, folder, { recursive: true, filter: (path) => path !== ssh });
    builtRepos = { folder, head: made };
  }
  const { head } = builtRepos;
  Object.defineProperty(pull, "headCommit", {
    get: () => gitIn(origin, "rev-parse", `refs/heads/${pull.branch}`),
  });

  const refused: RegExp[] = [];
  const dropped: RegExp[] = [];
  return {
    github,
    gh,
    repository,
    pull,
    comments: issue.comments,
    labels: () => issue.labels,
    checkout,
    head,
    git,
    commit(branch, files) {
      const worktree = mkdtempSync(join(root, "worktree-"));
      const isHere = git("branch", "--show-current") === branch;
      if (isHere) return commitIn(checkout, files);
      git("worktree", "add", "--quiet", worktree, branch);
      const made = commitIn(worktree, files);
      git("worktree", "remove", "--force", worktree);
      return made;
    },
    pushed: (branch = pull.branch) => gitIn(origin, "rev-parse", `refs/heads/${branch}`),
    someonePushes(branch = pull.branch) {
      const theirs = mkdtempSync(join(root, "theirs-"));
      gitIn(root, "clone", "--quiet", "--branch", branch, origin, theirs);
      gitIn(theirs, "config", "user.name", "someone");
      gitIn(theirs, "config", "user.email", "someone@example.invalid");
      gitIn(theirs, "config", "maintenance.auto", "false");
      commitIn(theirs, { "src/theirs.py": "theirs()\n" });
      gitIn(theirs, "push", "--quiet");
    },
    async askForALogin() {
      const server = await gitServerAskingForALogin(t, root);
      git("config", "remote.origin.url", `${server}/acme/shop.git`);
    },
    refusePushes() {
      mkdirSync(join(origin, "hooks"));
      const hook = "#!/bin/sh\necho 'protected branch' >&2\nexit 1\n";
      writeFileSync(join(origin, "hooks", "pre-receive"), hook, { mode: 0o755 });
    },
    refuse: (request) => refused.push(request),
    dropOnce: (request) => dropped.push(request),
    async fetch(input, init) {
      const sent = `${init?.method} ${new URL(String(input)).pathname} ${init?.body ?? ""}`;
      const drop = dropped.findIndex((request) => request.test(sent));
      if (drop !== -1) {
        dropped.splice(drop, 1);
        const cause = Object.assign(new Error("other side closed"), { code: "UND_ERR_SOCKET" });
        throw new TypeError("fetch failed", { cause });
      }
      if (!refused.some((request) => request.test(sent))) return github.fetch(input, init);
      const message = "Resource not accessible";
      const answer = sent.includes("/graphql")
        ? Response.json({ data: null, errors: [{ type: "FORBIDDEN", message }] })
        : Response.json({ message }, { status: 403 });
      return Object.defineProperty(answer, "url", { value: String(input) });
    },
    staged: (file) => readFileSync(join(checkout, ".factory", file), "utf8"),
  };
}

export const prepared = (shop: Shop, pr = PR) =>
  prepareReview(pr, { github: shop.fetch, checkout: shop.checkout });

export type Published = { end: ReviewEnd; printed: string[] };

export async function published(
  shop: Shop,
  agent: ReviewAgentRun | string = report(),
  review: PreparedReview = { pr: PR, head: shop.head },
  fixes = "HEAD",
): Promise<Published> {
  const printed: string[] = [];
  const answered = async (answer: string): Promise<ReviewAgentRun> => {
    const work = await checkReviewWork(review, { checkout: shop.checkout, fixes });
    return { result: "answered", answer, work };
  };
  const end = await publishReview(
    {
      review,
      agent: typeof agent === "string" ? await answered(agent) : agent,
      runUrl: RUN_URL,
    },
    {
      github: shop.fetch,
      print: (text) => printed.push(text),
      checkout: shop.checkout,
      home: HOME,
    },
  );
  return { end, printed };
}
