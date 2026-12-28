import { test } from "node:test";
import assert from "node:assert/strict";
import { renderRetroReport } from "../../interface.ts";
import type { RetroProposal } from "../../interface.ts";

const LINT: RetroProposal = {
  title: "Lint bans bare except",
  layer: "automated-check",
  repo: "acme/shop",
  problem: "Review fixed a bare except.",
  evidence: [{ cites: "review run 1", happened: "fixed a bare except" }],
  change: "Enable ruff rule E722.",
  paths: ["pyproject.toml"],
  impact: { level: "medium", reason: "one redone turn" },
  effort: { size: "S", reason: "one line" },
  aspects: ["quality"],
  worth_a_ticket: true,
};
const SKIPPED: RetroProposal = { ...LINT, title: "Skip", worth_a_ticket: false };

const SPELLED_OUT = `**Impact: medium** — one redone turn · **Effort: S** — one line

- **Layer:** automated-check
- **Repo:** acme/shop
- **Problem:** Review fixed a bare except.
- **Evidence:**
  - review run 1: fixed a bare except
- **Change:** Enable ruff rule E722.
- **Paths:** \`pyproject.toml\``;

test("a printed report spells out each proposal, those worth building first", () => {
  assert.equal(
    renderRetroReport("Two catches.", [SKIPPED, LINT]),
    `Two catches.

## Worth building

### Lint bans bare except
${SPELLED_OUT}

## Not worth building

### Skip
${SPELLED_OUT}`,
  );
});

test("a printed report with nothing worth building says so above the rest", () => {
  assert.equal(
    renderRetroReport("One catch.", [SKIPPED]),
    `One catch.

## Worth building
None worth building.

## Not worth building

### Skip
${SPELLED_OUT}`,
  );
});
