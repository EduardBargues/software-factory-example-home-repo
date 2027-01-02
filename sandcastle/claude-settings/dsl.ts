import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cloudSettings, localSettings } from "./interface.ts";
import type { ClaudeSettings } from "./interface.ts";

type Scenario = {
  file?: string;
  env: Record<string, string>;
  world: { settings?: ClaudeSettings; error?: string };
};

const VALID = {
  model: { local: "model-at-home", cloud: "model-in-the-cloud" },
  permission_mode: "plan",
  allowed_tools: ["Read"],
  denied_tools: ["Bash"],
  max_turns: 7,
};

const record = (scenario: Scenario, read: () => ClaudeSettings): void => {
  scenario.world = {};
  try {
    scenario.world.settings = read();
  } catch (error) {
    assert.ok(error instanceof Error);
    scenario.world.error = error.message;
  }
};

const fileHolding = (t: TestContext, text: string): Scenario => {
  const dir = mkdtempSync(join(tmpdir(), "claude-settings-"));
  t.after(() => rmSync(dir, { recursive: true }));
  const file = join(dir, "settings.json");
  writeFileSync(file, text);
  return { file, env: {}, world: {} };
};

export const given = {
  the_hubs_file_will_be_read(): Scenario {
    return { env: {}, world: {} };
  },

  the_file_will_say(t: TestContext, text: string): Scenario {
    return fileHolding(t, text);
  },

  the_file_will_hold_explore_with(t: TestContext, changes: Record<string, unknown>): Scenario {
    return fileHolding(t, JSON.stringify({ explore: { ...VALID, ...changes } }));
  },

  the_file_will_be_missing(): Scenario {
    return { file: join(tmpdir(), "no-such-folder", "settings.json"), env: {}, world: {} };
  },

  the_developer_will_set(scenario: Scenario, name: string, value: string): void {
    scenario.env[name] = value;
  },
};

export const when = {
  a_local_run_starts(scenario: Scenario, task: string): void {
    record(scenario, () => localSettings(task, scenario.env, scenario.file));
  },

  a_cloud_run_starts(scenario: Scenario, task: string): void {
    record(scenario, () => cloudSettings(task, scenario.file));
  },
};

export const outcome = {
  claude_got(scenario: Scenario, expected: Partial<ClaudeSettings>): void {
    assert.equal(scenario.world.error, undefined);
    assert.partialDeepStrictEqual(scenario.world.settings, expected);
  },

  it_was_refused_with(scenario: Scenario, refusal: (file?: string) => string): void {
    assert.equal(scenario.world.settings, undefined);
    assert.equal(scenario.world.error, refusal(scenario.file));
  },

  it_was_refused(scenario: Scenario, ...texts: string[]): void {
    assert.equal(scenario.world.settings, undefined);
    for (const text of texts) {
      assert.ok(scenario.world.error?.includes(text), `${scenario.world.error} lacks ${text}`);
    }
  },
};
