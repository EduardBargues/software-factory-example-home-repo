import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { checkTaskSkills } from "./interface.ts";

const REPORT_FIELDS: Record<string, string[]> = {
  explore: `request where path note blast_radius blast_radius.level blast_radius.note door door.type
    door.note size size.prs size.note readiness readiness.ready readiness.gaps risks duplicates built
    ticket reason verdict verdict.value verdict.reason`.split(/\s+/),
  review: `fixed path note left kind spec spec.criteria criterion met evidence verdict
    verdict.reason`.split(/\s+/),
  retro: `summary proposals title layer repo problem evidence cites happened change paths impact
    impact.level impact.reason effort effort.size effort.reason aspects worth_a_ticket`.split(
    /\s+/,
  ),
};

type Scenario = {
  hub: string;
  world: { printed: string[]; exitCode?: number };
};

const skillPath = (skill: string): string => `.claude/skills/${skill}/SKILL.md`;
const promptPath = (task: string): string => `prompts/python/${task}.prompt.md`;

const skillNaming = (fields: string[]): string =>
  fields.map((field) => `- \`${field}\`\n`).join("");

const longestAllowedPrompt = (task: string): string =>
  `Run the \`${task}\` skill.\n${"line\n".repeat(14)}`;

function write(hub: string, path: string, text: string): void {
  mkdirSync(dirname(join(hub, path)), { recursive: true });
  writeFileSync(join(hub, path), text);
}

export const given = {
  the_hub_will_follow_the_rules(t: TestContext): Scenario {
    const hub = mkdtempSync(join(tmpdir(), "task-skills-"));
    t.after(() => rmSync(hub, { recursive: true }));
    for (const [skill, fields] of Object.entries(REPORT_FIELDS)) {
      write(hub, skillPath(skill), skillNaming(fields));
    }
    for (const task of ["explore", "implement", "review", "retro"]) {
      write(hub, promptPath(task), longestAllowedPrompt(task));
    }
    return { hub, world: { printed: [] } };
  },

  the_skill_will_omit(scenario: Scenario, skill: string, fields: string[]): void {
    const kept = (REPORT_FIELDS[skill] ?? []).filter((field) => !fields.includes(field));
    write(scenario.hub, skillPath(skill), skillNaming(kept));
  },

  the_task_prompt_will_read(scenario: Scenario, task: string, text: string): void {
    write(scenario.hub, promptPath(task), text);
  },

  the_skill_will_be_missing(scenario: Scenario, skill: string): void {
    rmSync(join(scenario.hub, skillPath(skill)));
  },

  the_task_prompt_will_be_missing(scenario: Scenario, task: string): void {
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
