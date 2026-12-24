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
import { stageRetro } from "./retro-stage.ts";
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
