import { test } from "node:test";
import assert from "node:assert/strict";
import { tmpdir } from "node:os";
import { NOT_BUILT, REPO, aPoller, assertStopped } from "./dsl.ts";

const EXPLORE = ["sf:local", "agent:explore"];

test("--repo names the repo to watch", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.dependencies.checkoutFolder = tmpdir();
  poller.ticket(3, EXPLORE);
  assert.equal(await poller.watch("--repo", REPO), "waiting");
  assert.deepEqual(poller.started, [{ task: "explore", repo: REPO, number: 3 }]);
});

test("a checkout without a github repo is refused, asking for --repo", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.dependencies.checkoutFolder = tmpdir();
  assertStopped(poller, await poller.watch(), "refused", "no git remotes found", "--repo");
});

test("a repo that does not exist is refused, naming it", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  assertStopped(poller, await poller.watch("--repo", "acme/gone"), "refused", "acme/gone");
});

const BAD_ARGUMENTS: Record<string, string[]> = {
  "--verbose": ["--verbose"],
  "--repo without a value": ["--repo"],
  "--repo shop": ["--repo", "shop"],
  "two --repo": ["--repo", REPO, "--repo", "acme/docs"],
  "--interval without a value": ["--interval"],
  "--interval 0": ["--interval", "0"],
  "--interval 1.5": ["--interval", "1.5"],
  "--interval soon": ["--interval", "soon"],
  "--interval over a day": ["--interval", "86401"],
};

for (const [name, commandLine] of Object.entries(BAD_ARGUMENTS)) {
  test(`${name} is refused`, NOT_BUILT, async (t) => {
    const poller = aPoller(t);
    poller.ticket(3, EXPLORE);
    const end = await poller.watch(...commandLine);
    assertStopped(poller, end, "refused", commandLine[0] ?? "");
    assert.deepEqual(poller.started, []);
  });
}

test("every bad argument is named at once", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  const end = await poller.watch("--verbose", "--repo", "shop", "--interval", "0");
  assertStopped(poller, end, "refused", "--verbose", "--repo", "--interval");
});

test("no claude credential is refused, saying how to get one", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.dependencies.claudeCredentials = { ANTHROPIC_API_KEY: "" };
  assertStopped(poller, await poller.watch(), "refused", "claude setup-token");
  assert.deepEqual(poller.started, []);
});

test("two claude credentials are refused, naming both", NOT_BUILT, async (t) => {
  const poller = aPoller(t);
  poller.ticket(3, EXPLORE);
  poller.dependencies.claudeCredentials = {
    CLAUDE_CODE_OAUTH_TOKEN: "fake-token",
    ANTHROPIC_API_KEY: "fake-key",
  };
  const end = await poller.watch();
  assertStopped(poller, end, "refused", "CLAUDE_CODE_OAUTH_TOKEN", "ANTHROPIC_API_KEY");
  assert.deepEqual(poller.started, []);
});
