import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

test("when every task skill and task prompt follows the rules", (t) => {
  const scenario = given.a_hub_following_the_rules(t);
  when.the_check_runs(scenario);
  then.it_passed(scenario);
});

test("when the explore skill omits a required report field", (t) => {
  const scenario = given.a_hub_following_the_rules(t);
  given.a_skill_that_omits(scenario, "explore", ["door.type"]);
  when.the_check_runs(scenario);
  then.it_failed(scenario, [
    ".claude/skills/explore/SKILL.md: the skill does not name the required report field `door.type`",
  ]);
});

test("when the review skill omits a required report field", (t) => {
  const scenario = given.a_hub_following_the_rules(t);
  given.a_skill_that_omits(scenario, "review", ["spec.criteria"]);
  when.the_check_runs(scenario);
  then.it_failed(scenario, [
    ".claude/skills/review/SKILL.md: the skill does not name the required report field `spec.criteria`",
  ]);
});

test("when the retro skill omits a required proposal field", (t) => {
  const scenario = given.a_hub_following_the_rules(t);
  given.a_skill_that_omits(scenario, "retro", ["impact.reason"]);
  when.the_check_runs(scenario);
  then.it_failed(scenario, [
    ".claude/skills/retro/SKILL.md: the skill does not name the required report field `impact.reason`",
  ]);
});

test("when a skill omits a list field and a field of its items", (t) => {
  const scenario = given.a_hub_following_the_rules(t);
  given.a_skill_that_omits(scenario, "retro", ["evidence", "cites"]);
  when.the_check_runs(scenario);
  then.it_failed(scenario, [
    ".claude/skills/retro/SKILL.md: the skill does not name the required report field `evidence`",
    ".claude/skills/retro/SKILL.md: the skill does not name the required report field `cites`",
  ]);
});

test("when a task prompt is over the line limit", (t) => {
  const scenario = given.a_hub_following_the_rules(t);
  given.a_task_prompt(scenario, "explore", `Run the \`explore\` skill.\n${"line\n".repeat(15)}`);
  when.the_check_runs(scenario);
  then.it_failed(scenario, [
    "prompts/python/explore.prompt.md: the task prompt has 16 lines (limit 15): move procedure into the `explore` skill",
  ]);
});

test("when no task prompt names its task skill", (t) => {
  const scenario = given.a_hub_following_the_rules(t);
  given.a_task_prompt(scenario, "explore", "Explore the ticket.\n");
  given.a_task_prompt(scenario, "implement", "Implement the ticket.\n");
  given.a_task_prompt(scenario, "review", "Review the PR.\n");
  given.a_task_prompt(scenario, "retro", "Look back at the cycle.\n");
  when.the_check_runs(scenario);
  then.it_failed(scenario, [
    "prompts/python/explore.prompt.md: the task prompt does not name its task skill (`explore` skill)",
    "prompts/python/implement.prompt.md: the task prompt does not name its task skill (`implement` skill)",
    "prompts/python/review.prompt.md: the task prompt does not name its task skill (`review` skill)",
    "prompts/python/retro.prompt.md: the task prompt does not name its task skill (`retro` skill)",
  ]);
});

test("when a task skill and a task prompt are missing", (t) => {
  const scenario = given.a_hub_following_the_rules(t);
  given.a_missing_skill(scenario, "review");
  given.a_missing_task_prompt(scenario, "implement");
  given.a_skill_that_omits(scenario, "retro", ["impact.reason"]);
  when.the_check_runs(scenario);
  then.it_failed(scenario, [
    "prompts/python/implement.prompt.md: the file is missing",
    ".claude/skills/review/SKILL.md: the file is missing",
    ".claude/skills/retro/SKILL.md: the skill does not name the required report field `impact.reason`",
  ]);
});
