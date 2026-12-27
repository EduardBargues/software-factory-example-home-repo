import { test } from "node:test";
import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Gh } from "./gh.ts";
import type { RetroProposal } from "./interface.ts";
import { renderRetroReport } from "./retro-report.ts";
import { stageRetro, viewPr } from "./retro-stage.ts";
import type { RawPr } from "./retro-stage.ts";

const rawPr = (): RawPr => ({
  number: 9,
  title: "Poll skips closed issues (#7)",
  body: "Closes #7",
  url: "https://github.com/owner/child/pull/9",
  state: "CLOSED",
  mergedAt: null,
  closedAt: "2026-12-23T15:00:00Z",
  headRefName: "agent/implement/issue-7",
  closingIssuesReferences: [{ number: 7 }],
  commits: [],
  comments: [],
});

const ticket = {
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

function fakeGh(): { gh: Gh; calls: string[][] } {
  const calls: string[][] = [];
  const gh: Gh = (args) => {
    calls.push(args);
    if (args[1] === "graphql") return JSON.stringify({ data: { repository: { issue: ticket } } });
    if (args[0] === "run" && args[1] === "list") {
      const task = args[args.indexOf("-w") + 1];
      return JSON.stringify(
        task === "agent-review"
          ? [{ databaseId: 5, displayTitle: "x", conclusion: "success", headBranch: "b" }]
          : [],
      );
    }
    if (args[1]?.includes("/actions/artifacts"))
      return JSON.stringify({ id: 50, name: "run-review-9-5-1", expired: false, runId: 5 });
    if (args[0] === "run" && args[1] === "download") return "";
    if (args[0] === "pr" && args[1] === "diff") return "diff --git a/x b/x\n";
    return "";
  };
  return { gh, calls };
}

test("stageRetro stages a closed PR's cycle in the stage dir and returns its origin", () => {
  const root = mkdtempSync(join(tmpdir(), "retro-stage-"));
  const stageDir = join(root, ".factory", "retro");
  const logsDir = join(root, ".sandcastle", "logs");
  mkdirSync(logsDir, { recursive: true });
  writeFileSync(join(logsDir, "run-explore-7-1.json"), "{}");
  writeFileSync(join(logsDir, "run-explore-7-1.jsonl"), "{}");
  writeFileSync(join(logsDir, "run-explore-8-1.json"), "{}");
  writeFileSync(join(logsDir, "run-explore-8-1.jsonl"), "{}");
  const { gh, calls } = fakeGh();

  const origin = stageRetro(gh, rawPr(), { stageDir, logsDir });

  assert.deepEqual(origin.ticket, { number: 7, title: "Poll skips closed issues" });
  assert.deepEqual(origin.pr, {
    number: 9,
    title: "Poll skips closed issues (#7)",
    url: "https://github.com/owner/child/pull/9",
    outcome: "closed",
  });
  assert.deepEqual(origin.runs, [
    {
      name: "run-review-9-5-1",
      run: "https://github.com/owner/child/actions/runs/5",
      artifact: "https://github.com/owner/child/actions/runs/5/artifacts/50",
    },
  ]);
  assert.deepEqual(origin.local, ["run-explore-7-1.json"]);
  for (const f of ["ticket.md", "pr.md", "diff.patch", "runs.md"]) {
    assert.ok(existsSync(join(stageDir, f)), f);
  }
  assert.deepEqual(readdirSync(join(stageDir, "runs", "local")).sort(), [
    "run-explore-7-1.json",
    "run-explore-7-1.jsonl",
  ]);
  assert.match(
    readFileSync(join(stageDir, "runs.md"), "utf8"),
    /- runs\/local\/run-explore-7-1\.json · runs\/local\/run-explore-7-1\.jsonl/,
  );
  assert.match(readFileSync(join(stageDir, "ticket.md"), "utf8"), /Poll skips closed issues/);
  assert.equal(readFileSync(join(stageDir, "diff.patch"), "utf8"), "diff --git a/x b/x\n");
  assert.ok(
    calls.some((c) => c[0] === "run" && c[1] === "download" && c.includes("run-review-9-5-1")),
  );
});

test("stageRetro with no logs dir stages no local runs", () => {
  const root = mkdtempSync(join(tmpdir(), "retro-stage-"));
  const { gh } = fakeGh();
  const origin = stageRetro(gh, rawPr(), {
    stageDir: join(root, ".factory", "retro"),
    logsDir: join(root, ".sandcastle", "logs"),
  });
  assert.deepEqual(origin.local, []);
});

test("a PR is viewed in the repo asked for, and its human activity and ticket edits are staged", () => {
  const root = mkdtempSync(join(tmpdir(), "retro-stage-"));
  const stageDir = join(root, ".factory", "retro");
  const viewed: RawPr = {
    ...rawPr(),
    commits: [
      {
        oid: "abcdef1234567",
        messageHeadline: "Fix the poll by hand",
        committedDate: "2026-12-23T14:00:00Z",
        authors: [{ login: "", name: "Ada" }],
      },
    ],
    comments: [
      { author: { login: "ada" }, body: "Please rename it", createdAt: "2026-12-23T14:30:00Z" },
    ],
  };
  const edited = {
    ...ticket,
    userContentEdits: {
      nodes: [{ createdAt: "2026-12-22T10:00:00Z", editor: { login: "ada" }, diff: "Narrower" }],
    },
  };
  const { gh: ok } = fakeGh();
  const gh: Gh = (args, opts) => {
    if (args[0] === "pr" && args[1] === "view") {
      assert.deepEqual(args.slice(2, 5), ["9", "-R", "owner/child"]);
      return JSON.stringify(viewed);
    }
    if (args[1] === "graphql") return JSON.stringify({ data: { repository: { issue: edited } } });
    return ok(args, opts);
  };

  stageRetro(gh, viewPr(gh, "9", "owner/child"), { stageDir, logsDir: join(root, "logs") });

  assert.match(readFileSync(join(stageDir, "pr.md"), "utf8"), /Fix the poll by hand/);
  assert.match(readFileSync(join(stageDir, "pr.md"), "utf8"), /Please rename it/);
  assert.match(readFileSync(join(stageDir, "ticket.md"), "utf8"), /Narrower/);
});

test("a cycle still stages when gh can't list, download or diff, and names what is missing", () => {
  const root = mkdtempSync(join(tmpdir(), "retro-stage-"));
  const stageDir = join(root, ".factory", "retro");
  const { gh: ok } = fakeGh();
  const gh: Gh = (args, opts) => {
    if (args[1] === "list" && args.includes("agent-explore")) throw new Error("HTTP 500: list");
    if (args[1] === "download") throw new Error("HTTP 410: gone");
    if (args[1] === "diff") throw new Error("HTTP 406: too large");
    return ok(args, opts);
  };

  const origin = stageRetro(gh, rawPr(), { stageDir, logsDir: join(root, "logs") });

  assert.deepEqual(origin.runs, []);
  for (const missing of [
    "explore: could not list its workflow runs (HTTP 500: list)",
    "run-review-9-5-1: download failed (HTTP 410: gone)",
    "diff: gh pr diff failed (HTTP 406: too large)",
  ]) {
    assert.ok(origin.missing.includes(missing), JSON.stringify(origin.missing));
  }
  assert.equal(readFileSync(join(stageDir, "diff.patch"), "utf8"), "");
});

const proposal = (over: Partial<RetroProposal> = {}): RetroProposal => ({
  title: "Lint bans bare except",
  layer: "automated-check",
  repo: "owner/child",
  problem: "Review fixed a bare except.",
  evidence: [{ cites: "review run 1", happened: "fixed a bare except" }],
  change: "Enable ruff rule E722.",
  paths: ["pyproject.toml"],
  impact: { level: "medium", reason: "one redone turn" },
  effort: { size: "S", reason: "one line" },
  aspects: ["quality"],
  worth_a_ticket: true,
  ...over,
});

test("a printed report spells out each proposal, those worth building first", () => {
  const spelledOut = [
    "**Impact: medium** — one redone turn · **Effort: S** — one line",
    "",
    "- **Layer:** automated-check",
    "- **Repo:** owner/child",
    "- **Problem:** Review fixed a bare except.",
    "- **Evidence:**",
    "  - review run 1: fixed a bare except",
    "- **Change:** Enable ruff rule E722.",
    "- **Paths:** `pyproject.toml`",
  ];
  const skipped = proposal({ title: "Skip", worth_a_ticket: false });
  assert.equal(
    renderRetroReport("Two catches.", [proposal(), skipped]),
    [
      "Two catches.",
      "",
      "## Worth building",
      "",
      "### Lint bans bare except",
      ...spelledOut,
      "",
      "## Not worth building",
      "",
      "### Skip",
      ...spelledOut,
    ].join("\n"),
  );
});

test("a printed report with nothing worth building says so above the rest", () => {
  assert.match(
    renderRetroReport("One catch.", [proposal({ title: "Skip", worth_a_ticket: false })]),
    /\n## Worth building\nNone worth building\.\n\n## Not worth building\n\n### Skip\n/,
  );
});
