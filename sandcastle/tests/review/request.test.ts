import { test } from "node:test";
import assert from "node:assert/strict";
import { readReviewRequest } from "../../interface.ts";

for (const [args, expected] of [
  ["9", { kind: "dry-run", pr: 9, repo: null }],
  ["9 --dry-run", { kind: "dry-run", pr: 9, repo: null }],
  ["9 --post", { kind: "post", pr: 9, repo: null }],
  ["--repo acme/shop --post 120", { kind: "post", pr: 120, repo: "acme/shop" }],
] as const) {
  test(`"review ${args}" is a ${expected.kind} of PR ${expected.pr}`, () => {
    assert.deepEqual(readReviewRequest(args.split(" ")), expected);
  });
}

for (const [args, reason] of [
  [[], "no PR number given"],
  [["--post"], "no PR number given"],
  [["9", "10"], "several PRs given: 9 and 10"],
  [["9", "9"], "several PRs given: 9 and 9"],
  [["9", "--post", "--dry-run"], "--post and --dry-run can't be used together"],
  [["9", "--dry-run", "--post"], "--post and --dry-run can't be used together"],
  [["09"], "09 is not a PR number"],
  [["0"], "0 is not a PR number"],
  [["99999999999999999999"], "99999999999999999999 is not a PR number"],
  [["9", "--repo"], "--repo needs an owner/name"],
  [["9", "--repo", ""], "--repo needs an owner/name"],
  [["9", "--repo", "shop"], "--repo needs an owner/name, not shop"],
  [["9", "--repo", "--post"], "--repo needs an owner/name, not --post"],
  [["9", "--repo", "acme/.."], "--repo needs an owner/name, not acme/.."],
  [["9", "--repo", "./shop"], "--repo needs an owner/name, not ./shop"],
  [["9", "--repo", "acme/shop/pull"], "--repo needs an owner/name, not acme/shop/pull"],
  [
    ["9", "--repo", "acme/shop", "--repo", "acme/docs"],
    "several repos given: acme/shop and acme/docs",
  ],
  [
    ["9", "--repo", "acme/shop", "--repo", "acme/shop"],
    "several repos given: acme/shop and acme/shop",
  ],
  [["9", "--psot"], "unknown argument: --psot"],
  [["-9"], "unknown argument: -9"],
  [["9a"], "unknown argument: 9a"],
  [["x9"], "unknown argument: x9"],
] as const) {
  test(`"review ${args.join(" ")}" is refused: ${reason}`, () => {
    assert.deepEqual(readReviewRequest(args), { kind: "refused", reason });
  });
}
