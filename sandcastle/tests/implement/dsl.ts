import type { TestContext } from "node:test";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { runImplementStep } from "../../interface.ts";
import type { AcceptedImplementStep, ImplementStepEnd } from "../../interface.ts";
import { fakeGh } from "../fakes/gh.ts";
import { gitServerAskingForALogin } from "../fakes/git-server.ts";
import { fakeGithub, newIssue } from "../fakes/github.ts";
import type { FakeGithub, FakeIssue } from "../fakes/github.ts";
import type { FakeRepo } from "../fakes/github-repo.ts";

export const TICKET = { repo: "acme/shop", number: 12 };
export const HOME = "/srv/dev";
export const PR_URL = "https://github.com/acme/shop/pull/30";
export const CLOUD_BRANCH = "agent/implement/issue-12";
export const SUMMARY = "## Summary\n\nPolls each repo once.";

type Files = Record<string, string>;

export type Shop = {
  root: string;
  checkout: string;
  github: FakeGithub;
  repository: FakeRepo;
  ticket: FakeIssue;
  base: string;
  git: (...args: string[]) => string;
  commit: (branch: string, files: Files) => string;
  pushed: (branch: string) => string | undefined;
  someonePushes: (branch: string) => string;
  askForALogin: () => Promise<void>;
  labelsOf: (pr: number) => string[] | undefined;
};

let builtRepos: { folder: string; base: string } | undefined;

export function aShopWithATicket(t: TestContext): Shop {
  const root = mkdtempSync(join(tmpdir(), "implement-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const repository: FakeRepo = {
    name: TICKET.repo,
    pulls: [],
    artifacts: [],
    workflows: [],
    workflowRuns: [],
    branches: {},
  };
  const github = fakeGithub(
    t,
    [
      "GET issue",
      "PATCH comment",
      "GET issue/dependencies/blocked_by",
      "GET issue/comments",
      "POST issue/comments",
      "POST issue/labels",
      "DELETE issue/labels",
    ],
    { repository },
  );
  repository.afterOpening = ({ number, title = "" }) => {
    github.issues.push(newIssue({ repo: TICKET.repo, number, title, isPullRequest: true }));
  };
  fakeGh(t, TICKET.repo);
  const ticket = newIssue({ ...TICKET, title: "Poll once", body: "Skip the repeats." });
  github.issues.push(ticket);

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
    git("config", "url.git@github.com:.insteadOf", "https://github.com/");
    git("checkout", "--quiet", "-B", "main");
    const made = commitIn(checkout, {
      ".gitignore": ".factory/\n.sandcastle/\n",
      "pyproject.toml": "[tool.mypy]\nstrict = true\n",
    });
    git("push", "--quiet", "origin", "main");
    return made;
  };
  if (builtRepos) {
    cpSync(builtRepos.folder, root, { recursive: true });
  } else {
    const base = buildRepos();
    const folder = mkdtempSync(join(tmpdir(), "implement-built-"));
    process.once("exit", () => rmSync(folder, { recursive: true, force: true }));
    cpSync(root, folder, { recursive: true, filter: (path) => path !== ssh });
    builtRepos = { folder, base };
  }

  return {
    root,
    checkout,
    github,
    repository,
    ticket,
    base: builtRepos.base,
    git,
    commit(branch, files) {
      if (git("branch", "--show-current") === branch) return commitIn(checkout, files);
      const worktree = mkdtempSync(join(root, "worktree-"));
      git("worktree", "add", "--quiet", worktree, branch);
      const made = commitIn(worktree, files);
      git("worktree", "remove", "--force", worktree);
      return made;
    },
    pushed(branch) {
      return (
        gitIn(origin, "for-each-ref", "--format=%(objectname)", `refs/heads/${branch}`) || undefined
      );
    },
    someonePushes(branch) {
      const theirs = mkdtempSync(join(root, "theirs-"));
      gitIn(root, "clone", "--quiet", "--branch", branch, origin, theirs);
      gitIn(theirs, "config", "user.name", "someone");
      gitIn(theirs, "config", "user.email", "someone@example.invalid");
      gitIn(theirs, "config", "maintenance.auto", "false");
      const made = commitIn(theirs, { "src/theirs.py": "theirs()\n" });
      gitIn(theirs, "push", "--quiet");
      return made;
    },
    async askForALogin() {
      const server = await gitServerAskingForALogin(t, root);
      git("config", "remote.origin.url", `${server}/acme/shop.git`);
      git("config", "--remove-section", "url.git@github.com:");
      git("config", `url.${server}/.insteadOf`, "https://github.com/");
    },
    labelsOf: (pr) => github.issues.find(({ number }) => number === pr)?.labels,
  };
}

export type ShopWithWork = Shop & { head: string };

export function aShopWithWork(t: TestContext): ShopWithWork {
  const shop = aShopWithATicket(t);
  shop.git("switch", "--quiet", "-c", CLOUD_BRANCH);
  return { ...shop, head: shop.commit(CLOUD_BRANCH, { "src/poll.py": "poll()\n" }) };
}

export type StepRun = { end: ImplementStepEnd; printed: string[] };

export async function runStep(shop: Shop, step: AcceptedImplementStep): Promise<StepRun> {
  const printed: string[] = [];
  const end = await runImplementStep(step, {
    github: shop.github.fetch,
    print: (line) => printed.push(line),
    checkout: shop.checkout,
    home: HOME,
  });
  return { end, printed };
}

export const check = (
  shop: Shop,
  base = shop.base,
  head = shop.git("rev-parse", "HEAD"),
): Promise<StepRun> => runStep(shop, { kind: "check", base, head });

export function publish(shop: ShopWithWork, summaryFile?: string): Promise<StepRun> {
  const written = join(shop.root, "summary.md");
  writeFileSync(written, `${SUMMARY}\n`);
  return runStep(shop, {
    kind: "publish",
    ticket: TICKET.number,
    repo: TICKET.repo,
    ticketTitle: "Poll once",
    head: shop.head,
    summaryFile: summaryFile ?? written,
  });
}
