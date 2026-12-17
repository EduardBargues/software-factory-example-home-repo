import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildSweepReport,
  observeSweep,
  renderSweepReport,
  sweepJsonSchema,
} from "./sweep-report.ts";
import type { SweepObserved, SweepReport, SweepResult } from "./sweep-report.ts";

const OPTS = { repoRoot: "/Users/dev/code/child-repo", home: "/Users/dev" };
const WF = ".github/workflows/morning-rebase.yml";

const pr123 = (): SweepReport => ({
  summary: "Deletes all 13 comment lines from the workflow and its baseline entry.",
  sketch: [
    ` ${WF}`,
    "-# morning-rebase (REUSABLE) — keep open PRs fresh.",
    "-# ... (8-line header)",
    " name: morning-rebase",
  ].join("\n"),
  evidence: {
    before: `check-comments with the entry removed: ${WF}: 13 comments, baseline allows 0`,
    after: "pre-commit run --all-files passes, including check comments, zizmor and actionlint.",
  },
  merge_danger: {
    door: "two-way",
    blast_radius: "none",
    note: "Only comments are removed, so the workflow's behaviour is unchanged.",
  },
  comments: [
    {
      category: "Tautology",
      location: `${WF}:1`,
      comment: "morning-rebase (REUSABLE) — keep open PRs fresh.",
    },
    {
      category: "Rationale",
      location: `${WF}:2-5`,
      comment: "Called by a child repo's thin caller on schedule / workflow_dispatch /",
      destination: {
        kind: "pr",
        quote:
          "Called by a child repo's thin caller on schedule / workflow_dispatch /\npull_request(labeled). Pure git — no agent.",
      },
    },
    {
      category: "Rationale",
      location: `${WF}:6-8`,
      comment: "The push uses FACTORY_PAT (not GITHUB_TOKEN) so the rebased branch re-triggers",
      destination: { kind: "code", ref: "docs/factory/RUNBOOK.md, the FACTORY_PAT row" },
    },
    {
      category: "Rationale",
      location: `${WF}:29-30`,
      comment: "Defense-in-depth on a public repo: only a triage+ collaborator may trigger a",
      destination: { kind: "deleted" },
    },
    {
      category: "Excuse",
      location: `${WF}:84-86`,
      comment: "Push to an inline auth URL (persist-credentials is off), so a bare",
      issue: { number: 150, title: "Rebase pushes through an inline auth URL", action: "filed" },
    },
  ],
  lines_shed: { deleted: 13, added: 0, adr_added: 0 },
});

const seen = (o: Partial<SweepObserved> = {}): SweepObserved => ({
  path: WF,
  baselineCount: 13,
  deleted: 13,
  added: 0,
  adrAdded: 0,
  ...o,
});

function expectOk(r: SweepResult): Extract<SweepResult, { ok: true }> {
  if (!r.ok) assert.fail(JSON.stringify(r.errors));
  return r;
}

const errs = (r: unknown, o: Partial<SweepObserved> = {}): string[] => {
  const out = buildSweepReport(JSON.stringify(r), { ...OPTS, observed: seen(o) });
  return out.ok ? [] : out.errors;
};
const has = (e: string[], prefix: string): boolean => e.some((x) => x.startsWith(prefix));

test("renders the one fixed template with today's sections", () => {
  assert.equal(
    renderSweepReport(pr123(), WF),
    [
      "## Summary",
      "",
      "Deletes all 13 comment lines from the workflow and its baseline entry.",
      "",
      "```diff",
      ` ${WF}`,
      "-# morning-rebase (REUSABLE) — keep open PRs fresh.",
      "-# ... (8-line header)",
      " name: morning-rebase",
      "```",
      "",
      "## Evidence",
      "",
      `- **Before:** check-comments with the entry removed: ${WF}: 13 comments, baseline allows 0`,
      "  **After:** pre-commit run --all-files passes, including check comments, zizmor and actionlint.",
      "",
      "## Merge Danger",
      "",
      "**Door:** two-way",
      "",
      "**Blast Radius:** none",
      "",
      "Only comments are removed, so the workflow's behaviour is unchanged.",
      "",
      "## Classification",
      "",
      "| Old location | Comment | Category |",
      "|---|---|---|",
      `| \`${WF}:1\` | \`morning-rebase (REUSABLE) — keep open PRs fresh.\` | Tautology |`,
      `| \`${WF}:2-5\` | \`Called by a child repo's thin caller on schedule / workflow_dispatch /\` | Rationale |`,
      `| \`${WF}:6-8\` | \`The push uses FACTORY_PAT (not GITHUB_TOKEN) so the rebased branch re-triggers\` | Rationale |`,
      `| \`${WF}:29-30\` | \`Defense-in-depth on a public repo: only a triage+ collaborator may trigger a\` | Rationale |`,
      `| \`${WF}:84-86\` | \`Push to an inline auth URL (persist-credentials is off), so a bare\` | Excuse |`,
      "",
      "## Rationale moved",
      "",
      "| Old location | Destination |",
      "|---|---|",
      `| \`${WF}:2-5\` | this PR |`,
      `| \`${WF}:6-8\` | docs/factory/RUNBOOK.md, the FACTORY_PAT row |`,
      `| \`${WF}:29-30\` | deleted |`,
      "",
      `\`${WF}:2-5\`:`,
      "",
      "```text",
      "Called by a child repo's thin caller on schedule / workflow_dispatch /",
      "pull_request(labeled). Pure git — no agent.",
      "```",
      "",
      "## Excuses",
      "",
      `- #150 "Rebase pushes through an inline auth URL": filed, with locations \`${WF}:84-86\``,
      "",
      "## Lines shed",
      "",
      `\`${WF}\`: 13 lines shed (13 deleted, 0 added). ADR lines added: 0.`,
    ].join("\n"),
  );
});

test("leaves out Rationale moved and Excuses when they have no rows", () => {
  const r = pr123();
  r.comments = [{ category: "Tautology", location: `${WF}:1-13`, comment: "x" }];
  const body = expectOk(buildSweepReport(JSON.stringify(r), { ...OPTS, observed: seen() })).body;
  assert.doesNotMatch(body, /## Rationale moved|## Excuses/);
  assert.match(body, /## Summary[\s\S]*## Evidence[\s\S]*## Merge Danger[\s\S]*## Classification/);
});

test("text the agent writes around the report never reaches the PR: only exact JSON passes", () => {
  for (const raw of [
    "",
    "Committed d14e834 on the branch. I have no push credentials.\n\n## Summary\n...",
    `\`CI\` is set, so I'm running AFK.\n${JSON.stringify(pr123())}`,
    "```json\n" + JSON.stringify(pr123()) + "\n```",
  ]) {
    const r = buildSweepReport(raw, { ...OPTS, observed: seen() });
    assert.ok(!r.ok && r.errors.length === 1 && /not valid JSON/.test(r.errors[0] ?? ""), raw);
  }
});

test("an inventory line with no category is rejected", () => {
  const r: Record<string, unknown> = { ...pr123().comments[0]! };
  delete r["category"];
  assert.ok(has(errs({ ...pr123(), comments: [r] }), "comments[0].category:"));
});

test("a category outside Excuse, Rationale, Stale comment, Tautology is rejected", () => {
  for (const category of ["Stale", "Stale (since #80, new-factory-repo.sh defines it)", "Hack"]) {
    const e = errs({ ...pr123(), comments: [{ ...pr123().comments[0]!, category }] });
    assert.ok(has(e, "comments[0].category:"), JSON.stringify(e));
  }
});

test("a Rationale with no destination is rejected", () => {
  const e = errs({
    ...pr123(),
    comments: [{ category: "Rationale", location: `${WF}:1-13`, comment: "why" }],
  });
  assert.ok(has(e, "comments[0].destination:"), JSON.stringify(e));
});

test("an Excuse with no filed issue is rejected", () => {
  const e = errs({
    ...pr123(),
    comments: [{ category: "Excuse", location: `${WF}:1-13`, comment: "for now" }],
  });
  assert.ok(has(e, "comments[0].issue:"), JSON.stringify(e));
});

test("#117: overlapping comments are rejected, so no inventory line is classified twice", () => {
  const p = "scripts/provision-local-factory-labels.sh";
  const r = pr123();
  r.comments = [
    { category: "Stale comment", location: `${p}:7`, comment: "Called by new-factory-repo.sh" },
    { category: "Stale comment", location: `${p}:7-9`, comment: "run it by hand" },
    { category: "Tautology", location: `${p}:11-13`, comment: "Idempotent" },
    { category: "Stale comment", location: `${p}:12-13`, comment: "agent:* not handled" },
  ];
  const e = errs(r, { path: p, baselineCount: 7 });
  assert.ok(
    e.includes(
      "comments[1].location: overlaps comments[0]: every inventory line belongs to exactly one comment",
    ),
    JSON.stringify(e),
  );
  assert.ok(
    e.includes(
      "comments[3].location: overlaps comments[2]: every inventory line belongs to exactly one comment",
    ),
    JSON.stringify(e),
  );
  assert.ok(
    has(
      errs({ ...r, comments: [{ ...r.comments[0]!, location: `${p}:9-7` }] }),
      "comments[0].location: a line range",
    ),
  );
});

test("the report must match what the runner observed", () => {
  assert.deepEqual(errs(pr123(), { baselineCount: 14 }), [
    `comments: cover 13 lines, but the base baseline lists 14 comment lines in ${WF}`,
  ]);
  assert.deepEqual(errs(pr123(), { deleted: 12, added: 1, adrAdded: 30 }), [
    "lines_shed.deleted: reports 13, but the branch shows 12",
    "lines_shed.added: reports 0, but the branch shows 1",
    "lines_shed.adr_added: reports 0, but the branch shows 30",
  ]);
  const r = pr123();
  r.comments[0]!.location = "other.yml:1";
  assert.deepEqual(errs(r), [`comments[0].location: other.yml:1 is not in the swept file ${WF}`]);
});

test("#127: a verbatim comment or quote may hold a ~ path or tags; it renders as code", () => {
  const r = pr123();
  r.comments[1] = {
    category: "Rationale",
    location: `${WF}:2-5`,
    comment: "Local sandcastle engine deps — npm-installed into ~/.factory/sandcastle/<ref>/",
    destination: {
      kind: "pr",
      quote:
        "Local sandcastle engine deps — npm-installed into the per-ref cache\n(~/.factory/sandcastle/<ref>/), never committed.\n```",
    },
  };
  const body = expectOk(buildSweepReport(JSON.stringify(r), { ...OPTS, observed: seen() })).body;
  assert.match(
    body,
    /\| `Local sandcastle engine deps — npm-installed into ~\/\.factory\/sandcastle\/<ref>\/` \|/,
  );
  assert.match(body, /\n````text\n[\s\S]*\n```\n````\n/);
});

test("leak pass still fails closed on local paths and HTML in every other string", () => {
  const r = pr123();
  r.summary = "swept /Users/dev/code/child-repo/x.yml";
  r.merge_danger.note = "<details>hidden</details>";
  const e = errs(r);
  assert.deepEqual(e, [
    "summary: contains a local/absolute path",
    "merge_danger.note: HTML/tags are not allowed",
  ]);
});

test("table cells escape pipes and backticks in a comment", () => {
  const r = pr123();
  r.comments[0]!.comment = "use `a | b` here";
  assert.match(renderSweepReport(r, WF), /\| `` use `a \\\| b` here `` \| Tautology \|/);
});

test("the CLI gets a JSON Schema derived from the same schema, with field meanings", () => {
  const s = JSON.parse(sweepJsonSchema);
  assert.equal(s.additionalProperties, false);
  const variants = s.properties.comments.items.oneOf;
  assert.deepEqual(
    variants.map(
      (v: { properties: { category: { const: string } } }) => v.properties.category.const,
    ),
    ["Excuse", "Rationale", "Stale comment", "Tautology"],
  );
  assert.deepEqual(variants[0].required, ["category", "location", "comment", "issue"]);
  assert.deepEqual(variants[1].required, ["category", "location", "comment", "destination"]);
  assert.match(s.properties.comments.description, /First match wins/);
});

test("observeSweep reads the base baseline and the branch's numstat", () => {
  const calls: string[][] = [];
  const git = (args: string[]): string => {
    calls.push(args);
    if (args[0] === "show") return JSON.stringify({ files: { [WF]: 13, "b.sh": 2 } });
    if (args.at(-1) === WF) return `0\t13\t${WF}\n`;
    return "30\t0\tdocs/adr/0012-x.md\n4\t0\tdocs/adr/README.md\n";
  };
  assert.deepEqual(observeSweep(git, WF, "abc123"), {
    path: WF,
    baselineCount: 13,
    deleted: 13,
    added: 0,
    adrAdded: 34,
  });
  assert.deepEqual(calls[0], ["show", "abc123:.comment-baseline.json"]);
  assert.deepEqual(calls[1], ["diff", "--numstat", "abc123", "HEAD", "--", WF]);
});

const base = (): Omit<SweepReport, "comments" | "lines_shed"> => {
  const { comments: _c, lines_shed: _l, ...rest } = pr123();
  return rest;
};

test("#126 converts to a valid report: Rationale moved to docs and to this PR", () => {
  const p = ".github/workflows/auto-label.yml";
  const r: SweepReport = {
    ...base(),
    comments: [
      {
        category: "Tautology",
        location: `${p}:1`,
        comment: "auto-label (REUSABLE) — the factory's entry gate.",
      },
      {
        category: "Rationale",
        location: `${p}:2-5`,
        comment: "Called by a child repo's thin caller on `issues: opened`. When a COLLABORATOR …",
        destination: {
          kind: "code",
          ref: "docs/factory/RUNBOOK.md (FACTORY_PAT row, entry-gate row) and the workflow's if: and step names",
        },
      },
      {
        category: "Rationale",
        location: `${p}:6-7`,
        comment: "The `github` context here is the CALLER's event, so github.event.issue.* and …",
        destination: {
          kind: "pr",
          quote:
            "The `github` context here is the CALLER's event, so github.event.issue.* and $GITHUB_REPOSITORY resolve to the child repo.",
        },
      },
    ],
    lines_shed: { deleted: 7, added: 0, adr_added: 0 },
  };
  const body = expectOk(
    buildSweepReport(JSON.stringify(r), {
      ...OPTS,
      observed: seen({ path: p, baselineCount: 7, deleted: 7 }),
    }),
  ).body;
  assert.match(
    body,
    /\| `` The `github` context here is the CALLER's event, so github\.event\.issue\.\* and … `` \| Rationale \|/,
  );
  assert.match(body, /`\.github\/workflows\/auto-label\.yml`: 7 lines shed \(7 deleted, 0 added\)/);
});

test("#127 converts to a valid report although its quote holds a ~ path", () => {
  const r: SweepReport = {
    ...base(),
    comments: [
      {
        category: "Tautology",
        location: ".gitignore:1",
        comment: "Course skills (git-ignored; not committed)",
      },
      {
        category: "Tautology",
        location: ".gitignore:4",
        comment: "Local, machine-specific Claude config — never committed",
      },
      {
        category: "Tautology",
        location: ".gitignore:7",
        comment: "Agent git worktrees (Claude Code) — local checkouts, never committed",
      },
      {
        category: "Tautology",
        location: ".gitignore:10",
        comment: "Secrets — never commit (home repo holds no secrets by design)",
      },
      {
        category: "Rationale",
        location: ".gitignore:17-18",
        comment:
          "Local sandcastle engine deps — npm-installed into the per-ref cache (~/.factory/sandcastle/<ref>/), never committed; this guards an in-place exercise of the engine.",
        destination: {
          kind: "pr",
          quote:
            "Local sandcastle engine deps — npm-installed into the per-ref cache\n(~/.factory/sandcastle/<ref>/), never committed; this guards an in-place exercise of the engine.",
        },
      },
      { category: "Tautology", location: ".gitignore:32", comment: "OS / editor" },
    ],
    lines_shed: { deleted: 7, added: 0, adr_added: 0 },
  };
  expectOk(
    buildSweepReport(JSON.stringify(r), {
      ...OPTS,
      observed: seen({ path: ".gitignore", baselineCount: 7, deleted: 7 }),
    }),
  );
});
