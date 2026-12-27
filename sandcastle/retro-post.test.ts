import { test } from "node:test";
import assert from "node:assert/strict";
import type { Gh } from "./gh.ts";
import { postRetro, renderRetroTicket, renderSubIssue } from "./retro-post.ts";
import type { RetroFiling, RetroOrigin } from "./retro-post.ts";
import { renderRetroReport } from "./retro-report.ts";
import type { RetroProposal } from "./retro/interface.ts";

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
  aspects: ["quality"],
  worth_a_ticket: true,
  ...over,
});

type Call = { args: string[]; create: boolean | undefined };

type OpenIssue = {
  repo: string;
  number: number;
  title: string;
  labels: string[];
  state?: "open" | "closed";
};

function fakeGh(issues: OpenIssue[] = []): { gh: Gh; calls: Call[] } {
  const calls: Call[] = [];
  let next = 100;
  const gh: Gh = (args, opts) => {
    calls.push({ args, create: opts?.create });
    if (args.some((a) => a.endsWith("/sub_issues"))) return "{}";
    const list = args[1]?.match(/^repos\/(.+)\/issues\?state=open&labels=retro/);
    if (list)
      return issues
        .filter((o) => o.repo === list[1] && (o.state ?? "open") === "open")
        .map((o) =>
          JSON.stringify({
            id: o.number * 10,
            number: o.number,
            url: `https://x/issues/${o.number}`,
            title: o.title,
            labels: o.labels,
          }),
        )
        .join("\n");
    if (args[3]?.endsWith("/comments")) return JSON.stringify({ url: `https://x/c/${next++}` });
    const n = next++;
    return JSON.stringify({ id: n * 10, number: n, url: `https://x/issues/${n}` });
  };
  return { gh, calls };
}

const field = (args: string[], key: string): string[] =>
  args
    .filter((a, i) => args[i - 1] === "-f" && a.startsWith(`${key}=`))
    .map((a) => a.slice(key.length + 1));

const posts = (calls: Call[]): Call[] => calls.filter((c) => c.args[2] === "POST");

const creates = (calls: Call[]): Call[] =>
  posts(calls).filter((c) => c.args[3]?.endsWith("/issues"));

test("--post files one sub-issue per proposal worth building in its own repo, then the retro ticket, then links each", () => {
  const { gh, calls } = fakeGh();
  const filing: RetroFiling = {
    origin: origin(),
    summary: "Two catches.",
    ranked: [
      proposal(),
      proposal({
        title: "Hub skill names the seam",
        repo: "owner/hub",
        impact: { level: "low", reason: "r" },
      }),
    ],
  };
  const out = postRetro(filing, gh);
  assert.deepEqual(
    posts(calls).map((c) => c.args[3]),
    [
      "repos/owner/child/issues",
      "repos/owner/hub/issues",
      "repos/owner/child/issues",
      "repos/owner/child/issues/102/sub_issues",
      "repos/owner/child/issues/102/sub_issues",
    ],
  );
  assert.ok(posts(calls).every((c) => c.create === true));
  assert.deepEqual(
    posts(calls)
      .slice(3)
      .map((c) => c.args.at(-1)),
    ["sub_issue_id=1000", "sub_issue_id=1010"],
  );
  assert.equal(out.ticket.number, 102);
  assert.deepEqual(
    out.subIssues.map((s) => `${s.repo}#${s.number}`),
    ["owner/child#100", "owner/hub#101"],
  );
});

test("the retro ticket names its origin, lists the sub-issues in ranked order and spells out the rest", () => {
  const { gh, calls } = fakeGh();
  postRetro(
    {
      origin: origin(),
      summary: "Three catches.",
      ranked: [
        proposal({ title: "High", repo: "owner/hub", impact: { level: "high", reason: "r" } }),
        proposal({ title: "Low", impact: { level: "low", reason: "r" } }),
        proposal({ title: "Skip", worth_a_ticket: false }),
      ],
    },
    gh,
  );
  const ticket = creates(calls).at(-1)!.args;
  assert.deepEqual(field(ticket, "title"), ['Retro: #7 "Poll skips closed issues"']);
  assert.deepEqual(field(ticket, "labels[]"), [
    "retro",
    "impact:high",
    "effort:S",
    "factory-aspect:quality",
  ]);
  const body = field(ticket, "body")[0] ?? "";
  assert.ok(
    body.includes(
      [
        "## Proposals by impact over effort",
        "",
        "### Worth building",
        "",
        '1. owner/hub#100 "High" — impact high · effort S',
        '1. owner/child#101 "Low" — impact low · effort S',
        "",
        "### Not worth building",
        "",
        "<details><summary>Skip — impact medium · effort S</summary>",
        "",
        "**Impact: medium** — one redone turn · **Effort: S** — one line",
        "",
        "- **Layer:** automated-check",
        "- **Repo:** owner/child",
        "- **Problem:** Review fixed a bare except.",
        "- **Evidence:**",
        "  - review run 1: fixed a bare except",
        "- **Change:** Enable ruff rule E722.",
        "- **Paths:** `pyproject.toml`",
        "",
        "</details>",
      ].join("\n"),
    ),
    body,
  );
  assert.equal(creates(calls).length, 3);
  assert.match(
    body,
    /^## Why\n\n- \*\*Problem:\*\* Three catches\.\n- \*\*Origin:\*\* the retro of owner\/child#7 "Poll skips closed issues", PR owner\/child#9 .+ \(merged\)\.\n- \*\*Impact:\*\* high\n- \*\*Effort:\*\* S\n- \*\*Aspects:\*\* quality\n/,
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

test("a retro goal carries the highest impact, the largest effort and every aspect worth building", () => {
  const { gh, calls } = fakeGh();
  postRetro(
    {
      origin: origin(),
      summary: "s",
      ranked: [
        proposal({
          title: "A",
          impact: { level: "low", reason: "r" },
          effort: { size: "M", reason: "r" },
          aspects: ["cost", "autonomy"],
        }),
        proposal({ title: "B", aspects: ["cost"] }),
        proposal({ title: "C", aspects: ["security"], worth_a_ticket: false }),
      ],
    },
    gh,
  );
  assert.deepEqual(field(creates(calls).at(-1)!.args, "labels[]"), [
    "retro",
    "impact:medium",
    "effort:M",
    "factory-aspect:autonomy",
    "factory-aspect:cost",
  ]);
});

test("a labelled retro goal is never taken for a proposal seen before", () => {
  const title = 'Retro: #7 "Poll skips closed issues"';
  const { gh } = fakeGh([{ repo: "owner/child", number: 41, title, labels: SUB_LABELS }]);
  const out = postRetro({ origin: origin(), summary: "s", ranked: [proposal({ title })] }, gh);
  assert.deepEqual(out.recurred, []);
});

test("a retro ticket with nothing worth building says so above the rest", () => {
  const { gh, calls } = fakeGh();
  const out = postRetro(
    { origin: origin(), summary: "s", ranked: [proposal({ worth_a_ticket: false })] },
    gh,
  );
  assert.deepEqual(
    posts(calls).map((c) => c.args[3]),
    ["repos/owner/child/issues"],
  );
  assert.deepEqual(out.subIssues, []);
  assert.match(
    field(creates(calls)[0]!.args, "body")[0] ?? "",
    /\n### Worth building\n\nNone worth building\.\n\n### Not worth building\n\n<details><summary>Lint bans bare except /,
  );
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
  const ticket = renderRetroTicket({ origin: origin(), summary: "s", ranked: [] }, [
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
    { origin: { ...origin(), ticket: null }, summary: "Clean.", ranked: [] },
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

test("a failed filing names every issue and comment it already posted", () => {
  const { gh: ok } = fakeGh();
  const gh: Gh = (args, opts) => {
    if (args.some((a) => a.endsWith("/sub_issues"))) throw new Error("HTTP 422: cannot link");
    return ok(args, opts);
  };
  assert.throws(
    () => postRetro({ origin: origin(), summary: "s", ranked: [proposal()] }, gh),
    /^Error: HTTP 422: cannot link; already posted: https:\/\/x\/issues\/100, https:\/\/x\/issues\/101$/,
  );
});

const SUB_LABELS = ["retro", "impact:medium", "effort:S"];

test("a proposal matching an open retro sub-issue comments its evidence and origin there instead of filing", () => {
  const { gh, calls } = fakeGh([
    { repo: "owner/child", number: 40, title: "lint bans  bare except", labels: SUB_LABELS },
  ]);
  const out = postRetro(
    {
      origin: origin(),
      summary: "s",
      ranked: [proposal({ evidence: [{ cites: "review run 1", happened: "fixed it again" }] })],
    },
    gh,
  );
  assert.deepEqual(
    posts(calls).map((c) => c.args[3]),
    ["repos/owner/child/issues", "repos/owner/child/issues/40/comments"],
  );
  assert.ok(posts(calls).every((c) => c.create === true));
  const comment = field(posts(calls)[1]!.args, "body")[0] ?? "";
  assert.match(
    comment,
    /^Seen again in the retro of owner\/child#7 "Poll skips closed issues", PR owner\/child#9 .+, listed in https:\/\/x\/issues\/100\.\n/,
  );
  assert.ok(comment.includes("  - review run 1: fixed it again"), comment);
  assert.deepEqual(out.subIssues, []);
  assert.deepEqual(
    out.recurred.map((s) => `${s.repo}#${s.number}`),
    ["owner/child#40"],
  );
  const ticket = field(creates(calls).at(-1)!.args, "body")[0] ?? "";
  assert.ok(
    ticket.includes(
      '1. owner/child#40 "lint bans bare except" — impact medium · effort S · seen before',
    ),
    ticket,
  );
});

test("a proposal not worth building still comments on the open sub-issue it matches", () => {
  const { gh, calls } = fakeGh([
    { repo: "owner/child", number: 40, title: "Lint bans bare except", labels: SUB_LABELS },
  ]);
  const out = postRetro(
    { origin: origin(), summary: "s", ranked: [proposal({ worth_a_ticket: false })] },
    gh,
  );
  assert.deepEqual(
    posts(calls).map((c) => c.args[3]),
    ["repos/owner/child/issues", "repos/owner/child/issues/40/comments"],
  );
  assert.deepEqual(
    out.recurred.map((s) => s.number),
    [40],
  );
  assert.match(
    field(creates(calls)[0]!.args, "body")[0] ?? "",
    /### Not worth building\n\n1\. owner\/child#40 .+ · seen before\n/,
  );
});

test("a proposal matching only a closed retro sub-issue, a retro ticket or another repo's issue files a new one", () => {
  const { gh, calls } = fakeGh([
    { repo: "owner/child", number: 41, title: "Lint bans bare except", labels: ["retro"] },
    {
      repo: "owner/child",
      number: 43,
      title: "Lint bans bare except",
      labels: SUB_LABELS,
      state: "closed",
    },
    { repo: "owner/hub", number: 42, title: "Lint bans bare except", labels: SUB_LABELS },
  ]);
  const out = postRetro({ origin: origin(), summary: "s", ranked: [proposal()] }, gh);
  assert.ok(
    calls.some((c) => c.args[1]?.startsWith("repos/owner/child/issues?state=open&labels=retro")),
  );
  assert.deepEqual(
    posts(calls).map((c) => c.args[3]),
    [
      "repos/owner/child/issues",
      "repos/owner/child/issues",
      "repos/owner/child/issues/101/sub_issues",
    ],
  );
  assert.deepEqual(out.recurred, []);
  assert.equal(out.subIssues.length, 1);
});

test("two proposals with one title in the same retro file one sub-issue and comment on it", () => {
  const { gh, calls } = fakeGh();
  const out = postRetro(
    {
      origin: origin(),
      summary: "s",
      ranked: [proposal(), proposal({ title: "LINT bans bare except" })],
    },
    gh,
  );
  assert.deepEqual(
    posts(calls).map((c) => c.args[3]),
    [
      "repos/owner/child/issues",
      "repos/owner/child/issues",
      "repos/owner/child/issues/100/comments",
      "repos/owner/child/issues/101/sub_issues",
    ],
  );
  assert.deepEqual(
    out.subIssues.map((s) => s.number),
    [100],
  );
  assert.deepEqual(
    out.recurred.map((s) => s.number),
    [100],
  );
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
