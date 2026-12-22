import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CREDENTIAL_VARS,
  credentialChoice,
  credentialInEnvFile,
  envFileWith,
  shadowedVars,
} from "./credential.ts";

test("an empty answer picks the subscription token", () => {
  assert.equal(credentialChoice(""), "oauth-token");
  assert.equal(credentialChoice("  "), "oauth-token");
});

test("each numbered answer picks its credential", () => {
  assert.equal(credentialChoice("1"), "oauth-token");
  assert.equal(credentialChoice("2"), "api-key");
});

test("an unknown answer picks nothing", () => {
  assert.equal(credentialChoice("3"), undefined);
  assert.equal(credentialChoice("yes"), undefined);
});

test("the env file holds only the chosen credential", () => {
  const file = envFileWith("", "api-key", "sk-ant-x");
  assert.match(file, /^ANTHROPIC_API_KEY=sk-ant-x$/m);
  assert.doesNotMatch(file, /CLAUDE_CODE_OAUTH_TOKEN/);
});

test("re-onboarding with the other credential removes the old one", () => {
  const before = envFileWith("", "oauth-token", "tok-1");
  const after = envFileWith(before, "api-key", "sk-ant-2");
  assert.match(after, /^ANTHROPIC_API_KEY=sk-ant-2$/m);
  assert.doesNotMatch(after, /CLAUDE_CODE_OAUTH_TOKEN/);
  assert.doesNotMatch(after, /tok-1/);
});

test("re-onboarding keeps unrelated settings in the env file", () => {
  const after = envFileWith(
    "SANDCASTLE_EXPLORE_MODEL=m\nCLAUDE_CODE_OAUTH_TOKEN=tok\n",
    "oauth-token",
    "tok-2",
  );
  assert.match(after, /^SANDCASTLE_EXPLORE_MODEL=m$/m);
  assert.equal(after.match(/CLAUDE_CODE_OAUTH_TOKEN=/g)?.length, 1);
  assert.match(after, /^CLAUDE_CODE_OAUTH_TOKEN=tok-2$/m);
});

test("the credential stored in the env file is recognised", () => {
  assert.equal(credentialInEnvFile("ANTHROPIC_API_KEY=sk\n"), "api-key");
  assert.equal(credentialInEnvFile("export CLAUDE_CODE_OAUTH_TOKEN=t\n"), "oauth-token");
  assert.equal(credentialInEnvFile("# CLAUDE_CODE_OAUTH_TOKEN=t\nX=1\n"), undefined);
  assert.equal(credentialInEnvFile("ANTHROPIC_API_KEY=\n"), undefined);
});

test("the other credential is the one that could shadow the chosen one", () => {
  assert.deepEqual(shadowedVars("oauth-token"), [CREDENTIAL_VARS["api-key"]]);
  assert.deepEqual(shadowedVars("api-key"), [CREDENTIAL_VARS["oauth-token"]]);
});
