import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { EXPLORE, aCheckoutOf, REPO, aPoller, assertStopped } from "./dsl.ts";

test("--repo names the repo to watch", async (t) => {
  const poller = aPoller(t);
  poller.dependencies.checkoutFolder = tmpdir();
  poller.ticket(3, EXPLORE);
  assert.equal(await poller.watch("--repo", REPO), "waiting");
  assert.deepEqual(poller.started, [{ task: "explore", repo: REPO, number: 3 }]);
});

for (const origin of [
  "https://github.com/acme/shop",
  "git@github.com:acme/shop.git",
  "ssh://git@github.com/acme/shop.git",
  "git@github-work:acme/shop.git",
]) {
  test(`without --repo it watches the checkout's own repo: ${origin}`, async (t) => {
    const poller = aPoller(t);
    poller.dependencies.checkoutFolder = aCheckoutOf(t, origin);
    poller.ticket(3, EXPLORE);
    assert.equal(await poller.watch(), "waiting");
    assert.deepEqual(poller.started, [{ task: "explore", repo: REPO, number: 3 }]);
  });
}

for (const origin of [
  undefined,
  "https://gitlab.com/acme/shop.git",
  "https://gitlab.com/github-mirror/acme/shop",
]) {
  test(`a checkout whose origin is ${origin} is refused, asking for --repo`, async (t) => {
    const poller = aPoller(t);
    poller.dependencies.checkoutFolder = aCheckoutOf(t, origin);
    assertStopped(poller, await poller.watch(), "refused", "not a GitHub repo", "--repo");
  });
}

for (const repo of ["acme/gone", "acme/.github"]) {
  test(`${repo} does not exist, so it is refused, naming it`, async (t) => {
    const poller = aPoller(t);
    assertStopped(poller, await poller.watch("--repo", repo), "refused", `${repo} doesn't exist`);
  });
}

const REPO_RULE = "--repo must be owner/name";
const INTERVAL_RULE = "--interval must be a whole number of seconds from 1 to 86400";

const BAD_ARGUMENTS: [commandLine: string[], reason: string][] = [
  [["--verbose"], "unknown argument --verbose"],
  [["--repo"], REPO_RULE],
  [["--repo", "--verbose"], `${REPO_RULE}; unknown argument --verbose`],
  [["--repo", "shop"], REPO_RULE],
  [["--repo", "acme/.."], REPO_RULE],
  [["--repo", "https://github.com/acme/shop"], REPO_RULE],
  [["--repo", "acme/shop docs"], REPO_RULE],
  [["--repo", REPO, "--repo", "acme/docs"], "--repo is given more than once"],
  [["--once", "--once"], "--once is given more than once"],
  [["--interval"], INTERVAL_RULE],
  [["--interval", "0"], INTERVAL_RULE],
  [["--interval", "1.5"], INTERVAL_RULE],
  [["--interval", "soon"], INTERVAL_RULE],
  [["--interval", "86401"], INTERVAL_RULE],
];

for (const [commandLine, reason] of BAD_ARGUMENTS) {
  test(`${commandLine.join(" ")} is refused, saying why`, async (t) => {
    const poller = aPoller(t);
    poller.ticket(3, EXPLORE);
    assert.deepEqual(await poller.watch(...commandLine), { result: "refused", reason });
    assert.deepEqual(poller.started, []);
  });
}

test("an api key alone is enough", async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.dependencies.claudeCredentials = { ANTHROPIC_API_KEY: "fake-key" };
  assert.deepEqual(await poller.run("--once"), { result: "finished" });
  assert.equal(poller.started.length, 1);
});

const BOTH = "both CLAUDE_CODE_OAUTH_TOKEN and ANTHROPIC_API_KEY are set";

test("no claude credential is refused, saying how to get one", async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.dependencies.claudeCredentials = { ANTHROPIC_API_KEY: "" };
  assertStopped(poller, await poller.watch(), "refused", "claude setup-token");
  assert.deepEqual(poller.started, []);
});

test("two claude credentials are refused, naming both", async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.dependencies.claudeCredentials = {
    CLAUDE_CODE_OAUTH_TOKEN: "fake-token",
    ANTHROPIC_API_KEY: "fake-key",
  };
  const end = await poller.watch();
  assertStopped(poller, end, "refused", BOTH, "--setup");
  assert.deepEqual(poller.started, []);
});
