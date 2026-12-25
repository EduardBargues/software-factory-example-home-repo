import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkTaskSkills } from "./seam.ts";

const HUB = dirname(dirname(import.meta.dirname));

type Scenario = {
  hub: string;
  world: { printed: string[]; exitCode?: number };
};

const skillPath = (skill: string): string => `.claude/skills/${skill}/SKILL.md`;
const promptPath = (task: string): string => `prompts/python/${task}.prompt.md`;

export const given = {
  a_copy_of_the_hub(t: TestContext): Scenario {
    const hub = mkdtempSync(join(tmpdir(), "task-skills-"));
    t.after(() => rmSync(hub, { recursive: true }));
    for (const task of ["explore", "implement", "review", "retro"]) {
      cpSync(join(HUB, skillPath(task)), join(hub, skillPath(task)));
      cpSync(join(HUB, promptPath(task)), join(hub, promptPath(task)));
    }
    return { hub, world: { printed: [] } };
  },

  a_skill_that_omits(scenario: Scenario, skill: string, fields: string[]): void {
    const path = join(scenario.hub, skillPath(skill));
    const text = fields.reduce(
      (kept, field) => kept.replaceAll(`\`${field}\``, "it"),
      readFileSync(path, "utf8"),
    );
    writeFileSync(path, text);
  },

  a_task_prompt(scenario: Scenario, task: string, text: string): void {
    writeFileSync(join(scenario.hub, promptPath(task)), text);
  },

  a_missing_skill(scenario: Scenario, skill: string): void {
    rmSync(join(scenario.hub, skillPath(skill)));
  },

  a_missing_task_prompt(scenario: Scenario, task: string): void {
    rmSync(join(scenario.hub, promptPath(task)));
  },
};

export const when = {
  the_check_runs(scenario: Scenario): void {
    scenario.world.exitCode = checkTaskSkills(scenario.hub, (line) => {
      scenario.world.printed.push(line);
    });
  },
};

export const outcome = {
  it_passed(scenario: Scenario): void {
    assert.deepEqual(scenario.world, { printed: [], exitCode: 0 });
  },

  it_failed(scenario: Scenario, printed: string[]): void {
    assert.deepEqual(scenario.world, { printed, exitCode: 1 });
  },
};
