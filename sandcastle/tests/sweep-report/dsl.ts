import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { TestContext } from "node:test";
import { renderSweepPrBody } from "../../interface.ts";
import type { SweepRendering } from "../../interface.ts";

for (const name of Object.keys(process.env)) {
  if (name.startsWith("GIT_")) delete process.env[name];
}

export const SWEPT = "scripts/deploy.sh";
export const HOME = "/root";

const BEFORE = `#!/usr/bin/env bash
# Deploys the app.
# The database is slow to wake up,
# so the first try often fails.
deploy --retry 3
# Wait for the cache, for now.
sleep 5
`;
export const AFTER = `#!/usr/bin/env bash
deploy --retry 3
sleep 5
`;

export const tautology = {
  category: "Tautology",
  location: `${SWEPT}:2`,
  comment: "Deploys the app.",
};
export const rationale = {
  category: "Decision record",
  location: `${SWEPT}:3-4`,
  comment: "The database is slow to wake up,",
  destination: {
    kind: "pr",
    quote: "The database is slow to wake up,\nso the first try often fails.",
  },
};
export const excuse = {
  category: "Excuse",
  location: `${SWEPT}:6`,
  comment: "Wait for the cache, for now.",
  issue: { number: 150, title: "Deploy sleeps instead of checking the cache", action: "filed" },
};

export const report = (changes: object = {}): object => ({
  summary: "Deletes all 4 comment lines from the deploy script.",
  sketch: "-# Deploys the app.\n deploy --retry 3",
  evidence: {
    before: `check-comments: ${SWEPT}: 4 comments, baseline allows 0`,
    after: "Every hook passes.",
  },
  merge_danger: { door: "two-way", blast_radius: "none", note: "Only comments are removed." },
  comments: [tautology, rationale, excuse],
  ...changes,
});

type Files = Record<string, string>;

type Sweep = {
  sweptFile?: string;
  before?: Files;
  baseline?: string | null;
  after?: Files;
};

export type SweptBranch = {
  checkoutFolder: string;
  baseCommit: string;
  commitOutsideTheBranch: () => string;
  render: (
    report: object | string,
    asked?: { baseCommit?: string; sweptFile?: string; homeFolder?: string },
  ) => Promise<SweepRendering>;
};

export function aSweptBranch(t: TestContext, sweep: Sweep = {}): SweptBranch {
  const { sweptFile = SWEPT, before = {}, after = { [sweptFile]: AFTER } } = sweep;
  const { baseline = JSON.stringify({ files: { [sweptFile]: 4 } }) } = sweep;
  const checkoutFolder = mkdtempSync(join(tmpdir(), "sweep-"));
  t.after(() => rmSync(checkoutFolder, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync("git", args, { cwd: checkoutFolder, encoding: "utf8" }).trim();
  const commit = (files: Files): string => {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(checkoutFolder, name)), { recursive: true });
      writeFileSync(join(checkoutFolder, name), text);
    }
    git("add", "--all");
    git("commit", "--quiet", "--allow-empty", "--message", "change");
    return git("rev-parse", "HEAD");
  };
  git("init", "--quiet", "--initial-branch", "sweep");
  git("config", "user.name", "t");
  git("config", "user.email", "t@example.invalid");
  git("config", "core.hooksPath", "/dev/null");
  git("config", "commit.gpgsign", "false");
  const allowed: Files = baseline === null ? {} : { ".comment-baseline.json": baseline };
  const baseCommit = commit({ [sweptFile]: BEFORE, ...allowed, ...before });
  const lowered: Files = baseline === null ? {} : { ".comment-baseline.json": '{"files": {}}' };
  commit({ ...lowered, ...after });
  return {
    checkoutFolder,
    baseCommit,
    commitOutsideTheBranch() {
      git("checkout", "--quiet", "-b", "other", baseCommit);
      const other = commit({ "other.txt": "other" });
      git("checkout", "--quiet", "sweep");
      return other;
    },
    render: (written, asked = {}) =>
      renderSweepPrBody(
        {
          report: typeof written === "string" ? written : JSON.stringify(written),
          sweptFile: asked.sweptFile ?? sweptFile,
          baseCommit: asked.baseCommit ?? baseCommit,
        },
        { checkoutFolder, homeFolder: asked.homeFolder ?? HOME },
      ),
  };
}

export const bodyOf = (rendering: SweepRendering): string => {
  if (rendering.result !== "rendered") throw new Error(JSON.stringify(rendering));
  return rendering.prBody;
};
