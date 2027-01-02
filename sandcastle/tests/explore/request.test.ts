import { test } from "node:test";
import assert from "node:assert/strict";
import { readExploreRequest, readExploreStep } from "../../interface.ts";

const USAGE =
  "usage: cloud.ts explore schema | stage <ticket> <owner/name> | post <ticket> <owner/name> <report-file> | hand-off <ticket> <owner/name> <report-file>";

for (const [args, expected] of [
  ["9", { kind: "dry-run", ticket: 9, repo: null }],
  ["9 --dry-run", { kind: "dry-run", ticket: 9, repo: null }],
  ["9 --post", { kind: "post", ticket: 9, repo: null }],
  ["--repo acme/shop --post 120", { kind: "post", ticket: 120, repo: "acme/shop" }],
  ["9 --repo acme/.github", { kind: "dry-run", ticket: 9, repo: "acme/.github" }],
] as const) {
  test(`"explore ${args}" is a ${expected.kind} of ticket ${expected.ticket}`, () => {
    assert.deepEqual(readExploreRequest(args.split(" ")), expected);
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
  test(`"explore ${args.join(" ")}" is refused: ${reason}`, () => {
    assert.deepEqual(readExploreRequest(args), { kind: "refused", reason });
  });
}

for (const [args, expected] of [
  ["schema", { kind: "schema" }],
  ["stage 120 acme/shop", { kind: "stage", ticket: 120, repo: "acme/shop" }],
  [
    "post 12 acme/shop report.json",
    { kind: "post", ticket: 12, repo: "acme/shop", reportFile: "report.json" },
  ],
  [
    "hand-off 12 acme/shop report.json",
    { kind: "hand-off", ticket: 12, repo: "acme/shop", reportFile: "report.json" },
  ],
] as const) {
  test(`"cloud.ts explore ${args}" names the ${expected.kind} step`, () => {
    assert.deepEqual(readExploreStep(args.split(" ")), expected);
  });
}

for (const [args, reason] of [
  [[], "no step given"],
  [[""], "no step given"],
  [["render"], "unknown step: render"],
  [["toString"], "unknown step: toString"],
  [["schema", "9"], "schema takes 0 arguments, not 1"],
  [["stage", "9"], "stage takes 2 arguments, not 1"],
  [["stage", "9", "acme/shop", "extra"], "stage takes 2 arguments, not 3"],
  [["post", "9", "acme/shop"], "post takes 3 arguments, not 2"],
  [["hand-off", "9", "acme/shop"], "hand-off takes 3 arguments, not 2"],
  [["stage", "", "acme/shop"], "stage was given an empty argument"],
  [["post", "9", "acme/shop", " "], "post was given an empty argument"],
  [["stage", "09", "acme/shop"], "09 is not a ticket number"],
  [["stage", "9a", "acme/shop"], "9a is not a ticket number"],
  [["stage", "1e3", "acme/shop"], "1e3 is not a ticket number"],
  [["post", "a9", "acme/shop", "report.json"], "a9 is not a ticket number"],
  [["hand-off", "9", "shop", "report.json"], "shop is not an owner/name"],
] as const) {
  test(`"cloud.ts explore ${args.join(" ")}" is refused: ${reason}`, () => {
    assert.deepEqual(readExploreStep(args), { kind: "refused", reason: `${reason}\n${USAGE}` });
  });
}
