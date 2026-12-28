import { test } from "node:test";
import assert from "node:assert/strict";
import { retroTicketOf, stage } from "./staging-dsl.ts";
import type { Cycle } from "./staging-dsl.ts";

test("a post is refused when an open retro ticket names the PR, naming that ticket", async (t) => {
  const change = (cycle: Cycle): void => {
    cycle.issues = [retroTicketOf(8, { number: 99 }), retroTicketOf(9)];
  };
  const staged = await stage(t, change, { willPost: true });
  const reason =
    "PR #9 already has an open retro ticket, https://github.com/acme/shop/issues/100: close it to post another";
  assert.deepEqual(staged, { staging: { kind: "refused", reason }, files: undefined });
});

for (const [name, issue] of Object.entries({
  "the earlier retro ticket is closed": retroTicketOf(9, { state: "closed" }),
  "the open retro ticket is another PR's": retroTicketOf(91),
  "another retro only cites the PR": retroTicketOf(8, {
    body: "- **Evidence:**\n  - https://github.com/acme/shop/pull/9 (merged): it redid the fix",
  }),
  "another retro's evidence cites the PR as the retro ticket does": retroTicketOf(8, {
    body: "- **Evidence:**\n  - PR: https://github.com/acme/shop/pull/9 (merged): it redid the fix",
  }),
})) {
  test(`a post goes ahead when ${name}`, async (t) => {
    const change = (cycle: Cycle): void => {
      cycle.issues = [issue];
    };
    const { staging } = await stage(t, change, { willPost: true });
    assert.equal(staging.kind, "staged");
  });
}

test("a dry run goes ahead when the PR has an open retro ticket", async (t) => {
  const change = (cycle: Cycle): void => {
    cycle.issues = [retroTicketOf(9)];
  };
  const { staging } = await stage(t, change, { willPost: false });
  assert.equal(staging.kind, "staged");
});
