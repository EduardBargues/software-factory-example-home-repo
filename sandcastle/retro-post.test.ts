import { test } from "node:test";
import assert from "node:assert/strict";
import type { Gh } from "./gh.ts";
import { postRetro, renderRetroTicket, renderSubIssue } from "./retro-post.ts";
import type { RetroFiling, RetroOrigin } from "./retro-post.ts";
import type { RetroProposal } from "./retro-report.ts";

const origin = (): RetroOrigin => ({
  repo: "owner/child",
  ticket: { number: 7, title: "Poll skips closed issues" },
  pr: {
    number: 9,
    title: "Poll skips closed issues (#7)",
    url: "https://x/pull/9",
    outcome: "merged",
  },
  runs: [
    {
      name: "run-review-9-1-2",
      run: "https://x/actions/runs/1",
      artifact: "https://x/actions/runs/1/artifacts/5",
    },
  ],
  local: ["run-explore-7-3.json"],
  missing: ["implement: run 4 kept no artifact"],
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
  worth_a_ticket: true,
  ...over,
});

type Call = { args: string[]; create: boolean | undefined };

function fakeGh(): { gh: Gh; calls: Call[] } {
  const calls: Call[] = [];
  let next = 100;
  const gh: Gh = (args, opts) => {
    calls.push({ args, create: opts?.create });
    if (args.some((a) => a.endsWith("/sub_issues"))) return "{}";
    const n = next++;
    return JSON.stringify({ id: n * 10, number: n, url: `https://x/issues/${n}` });
  };
  return { gh, calls };
}

const field = (args: string[], key: string): string[] =>
  args
    .filter((a, i) => args[i - 1] === "-f" && a.startsWith(`${key}=`))
    .map((a) => a.slice(key.length + 1));

const creates = (calls: Call[]): Call[] => calls.filter((c) => c.args[3]?.endsWith("/issues"));

test("--post files one sub-issue per proposal in its own repo, then the retro ticket, then links each", () => {
  const { gh, calls } = fakeGh();
  const filing: RetroFiling = {
    origin: origin(),
    summary: "Two catches.",
    proposals: [
      proposal({
        title: "Hub skill names the seam",
        repo: "owner/hub",
        impact: { level: "low", reason: "r" },
      }),
      proposal(),
    ],
  };
  const out = postRetro(filing, gh);
  assert.deepEqual(
    calls.map((c) => c.args[3]),
    [
      "repos/owner/child/issues",
      "repos/owner/hub/issues",
      "repos/owner/child/issues",
      "repos/owner/child/issues/102/sub_issues",
      "repos/owner/child/issues/102/sub_issues",
    ],
  );
  assert.ok(calls.every((c) => c.create === true));
  assert.deepEqual(
    calls.slice(3).map((c) => c.args.at(-1)),
    ["sub_issue_id=1000", "sub_issue_id=1010"],
  );
  assert.equal(out.ticket.number, 102);
  assert.deepEqual(
    out.subIssues.map((s) => `${s.repo}#${s.number}`),
    ["owner/child#100", "owner/hub#101"],
  );
});

test("the retro ticket names its origin and lists the sub-issues by impact over effort", () => {
  const { gh, calls } = fakeGh();
  postRetro(
    {
      origin: origin(),
      summary: "Three catches.",
      proposals: [
        proposal({ title: "Low", impact: { level: "low", reason: "r" } }),
        proposal({ title: "Skip", worth_a_ticket: false }),
        proposal({ title: "High", repo: "owner/hub", impact: { level: "high", reason: "r" } }),
      ],
    },
    gh,
  );
  const ticket = creates(calls).at(-1)!.args;
  assert.deepEqual(field(ticket, "title"), ['Retro: #7 "Poll skips closed issues"']);
  assert.deepEqual(field(ticket, "labels[]"), ["retro"]);
  const body = field(ticket, "body")[0] ?? "";
  assert.ok(
    body.includes(
      [
        "## Proposals by impact over effort",
        "",
        '1. owner/hub#100 "High" — impact high · effort S',
        '1. owner/child#101 "Low" — impact low · effort S',
        "",
        "### Not worth a ticket",
        "",
        '1. owner/child#102 "Skip" — impact medium · effort S',
      ].join("\n"),
    ),
    body,
  );
  assert.match(
    body,
    /^Retro of owner\/child#7 "Poll skips closed issues", PR owner\/child#9 .+ \(merged\)\.\n\nThree catches\./,
  );
  for (const s of [
    "- PR: https://x/pull/9 (merged)",
    "  - [run-review-9-1-2](https://x/actions/runs/1) · [artifact](https://x/actions/runs/1/artifacts/5)",
    "  - `run-explore-7-3.json`",
    "  - implement: run 4 kept no artifact",
  ]) {
    assert.ok(body.includes(s), s);
  }
});

test("each sub-issue shows impact and effort on its first line and carries them as labels", () => {
  const issue = renderSubIssue(
    proposal({ impact: { level: "high", reason: "saves $1" } }),
    origin(),
  );
  assert.equal(issue.repo, "owner/child");
  assert.equal(issue.title, "Lint bans bare except");
  assert.equal(issue.body.split("\n")[0], "**Impact: high** — saves $1 · **Effort: S** — one line");
  assert.deepEqual(issue.labels, ["retro", "impact:high", "effort:S"]);
  assert.match(
    issue.body,
    /\nFrom the retro of owner\/child#7 "Poll skips closed issues", PR owner\/child#9 /,
  );
  assert.doesNotMatch(issue.body, /For a human/);
});

test("a protected-path proposal is filed for a human with no pipeline-starting label", () => {
  const issue = renderSubIssue(
    proposal({ paths: ["src/app.py", ".github/workflows/ci.yml", "CODING_STANDARDS.md"] }),
    origin(),
  );
  assert.ok(issue.labels.every((l) => !l.startsWith("agent:") && l !== "ready-for-agent"));
  assert.match(
    issue.body,
    /\n\*\*For a human\.\*\* It touches a protected path \(`\.github\/workflows\/ci\.yml`, `CODING_STANDARDS\.md`\)/,
  );
  const ticket = renderRetroTicket({ origin: origin(), summary: "s", proposals: [] }, [
    {
      proposal: proposal({ paths: [".config/x"] }),
      filed: { repo: "owner/child", id: 1, number: 5, url: "u" },
    },
  ]);
  assert.match(
    ticket.body,
    /1\. owner\/child#5 "Lint bans bare except" — impact medium · effort S · for a human/,
  );
});

test("a retro with no proposals files the retro ticket saying so, and no sub-issues", () => {
  const { gh, calls } = fakeGh();
  const out = postRetro(
    { origin: { ...origin(), ticket: null }, summary: "Clean.", proposals: [] },
    gh,
  );
  assert.equal(calls.length, 1);
  assert.deepEqual(out.subIssues, []);
  const args = calls[0]!.args;
  assert.deepEqual(field(args, "title"), ['Retro: PR #9 "Poll skips closed issues (#7)"']);
  const body = field(args, "body")[0] ?? "";
  assert.match(body, /\nNo proposals: the cycle shows nothing to improve\.\n/);
  assert.match(body, /- Ticket: none \(the PR names no closing issue\)/);
});

test("a failed filing names every issue it already filed", () => {
  const { gh: ok } = fakeGh();
  const gh: Gh = (args, opts) => {
    if (args.some((a) => a.endsWith("/sub_issues"))) throw new Error("HTTP 422: cannot link");
    return ok(args, opts);
  };
  assert.throws(
    () => postRetro({ origin: origin(), summary: "s", proposals: [proposal()] }, gh),
    /^Error: HTTP 422: cannot link; already filed: https:\/\/x\/issues\/100, https:\/\/x\/issues\/101$/,
  );
});
