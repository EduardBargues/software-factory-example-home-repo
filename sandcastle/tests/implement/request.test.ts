import { test } from "node:test";
import assert from "node:assert/strict";
import { readImplementRequest, readImplementStep } from "../../interface.ts";

const USAGE =
  "usage: cloud.ts implement check <base-commit> <head-commit> | publish <ticket> <owner/name> <head-commit> <ticket-title> <summary-file>";
const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const HEAD = "89abcdef0123456789abcdef0123456789abcdef";

for (const [args, expected] of [
  ["9", { kind: "dry-run", ticket: 9, repo: null }],
  ["9 --dry-run", { kind: "dry-run", ticket: 9, repo: null }],
  ["9 --post", { kind: "post", ticket: 9, repo: null }],
  ["--repo acme/shop --post 120", { kind: "post", ticket: 120, repo: "acme/shop" }],
] as const) {
  test(`"implement ${args}" is a ${expected.kind} of ticket ${expected.ticket}`, () => {
    assert.deepEqual(readImplementRequest(args.split(" ")), expected);
  });
}

for (const [args, reason] of [
  [[], "no ticket number given"],
  [["--post"], "no ticket number given"],
  [["9", "10"], "several tickets given: 9 and 10"],
  [["9", "--post", "--dry-run"], "--post and --dry-run can't be used together"],
  [["09"], "09 is not a ticket number"],
  [["0"], "0 is not a ticket number"],
  [["99999999999999999999"], "99999999999999999999 is not a ticket number"],
  [["9", "--repo"], "--repo needs an owner/name"],
  [["9", "--repo", ""], "--repo needs an owner/name"],
  [["9", "--repo", "shop"], "--repo needs an owner/name, not shop"],
  [["9", "--repo", "--post"], "--repo needs an owner/name, not --post"],
  [["9", "--repo", "acme/.."], "--repo needs an owner/name, not acme/.."],
  [["9", "--repo", "./shop"], "--repo needs an owner/name, not ./shop"],
  [["9", "--repo", "acme/shop/issues"], "--repo needs an owner/name, not acme/shop/issues"],
  [["9", "--repo", "a/b", "--repo", "a/c"], "several repos given: a/b and a/c"],
  [["9", "--psot"], "unknown argument: --psot"],
  [["-9"], "unknown argument: -9"],
  [["9a"], "unknown argument: 9a"],
  [["x9"], "unknown argument: x9"],
] as const) {
  test(`"implement ${args.join(" ")}" is refused: ${reason}`, () => {
    assert.deepEqual(readImplementRequest(args), { kind: "refused", reason });
  });
}

test("the check step names the commit the agent started from and the one it ended at", () => {
  assert.deepEqual(readImplementStep(["check", COMMIT, HEAD]), {
    kind: "check",
    base: COMMIT,
    head: HEAD,
  });
});

test("the publish step names the ticket, the checked commit and the summary's file", () => {
  assert.deepEqual(
    readImplementStep(["publish", "120", "acme/shop", COMMIT, "Poll once", "summary.md"]),
    {
      kind: "publish",
      ticket: 120,
      repo: "acme/shop",
      head: COMMIT,
      ticketTitle: "Poll once",
      summaryFile: "summary.md",
    },
  );
});

for (const [args, reason] of [
  [[], "no step given"],
  [[""], "no step given"],
  [["toString"], "unknown step: toString"],
  [["check", COMMIT], "check takes 2 arguments, not 1"],
  [["check", COMMIT, HEAD, "extra"], "check takes 2 arguments, not 3"],
  [["check", "", HEAD], "check was given an empty argument"],
  [["check", "--staged", HEAD], "--staged is not a commit"],
  [["check", `${COMMIT}0`, HEAD], `${COMMIT}0 is not a commit`],
  [["check", `-${COMMIT}`, HEAD], `-${COMMIT} is not a commit`],
  [["check", COMMIT, "HEAD"], "HEAD is not a commit"],
  [["publish", "9", "acme/shop", COMMIT, "Poll"], "publish takes 5 arguments, not 4"],
  [["publish", "9", "acme/shop", "", "Poll", "s.md"], "publish was given an empty argument"],
  [["publish", "9", "acme/shop", COMMIT, " ", "s.md"], "publish was given an empty argument"],
  [["publish", "09", "acme/shop", COMMIT, "Poll", "s.md"], "09 is not a ticket number"],
  [["publish", "1e3", "acme/shop", COMMIT, "Poll", "s.md"], "1e3 is not a ticket number"],
  [["publish", "9", "shop", COMMIT, "Poll", "s.md"], "shop is not an owner/name"],
  [["publish", "9", "acme/shop", "main", "Poll", "s.md"], "main is not a commit"],
] as const) {
  test(`"cloud.ts implement ${args.join(" ")}" is refused: ${reason}`, () => {
    assert.deepEqual(readImplementStep(args), { kind: "refused", reason: `${reason}\n${USAGE}` });
  });
}
