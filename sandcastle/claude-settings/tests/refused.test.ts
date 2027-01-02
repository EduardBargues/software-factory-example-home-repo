import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

test("when the task has no settings", (t) => {
  const scenario = given.the_file_will_hold_explore_with(t, {});
  when.a_cloud_run_starts(scenario, "review");
  then.it_was_refused(scenario, "settings.json", "no settings for the task 'review'");
});

test("when the task is named like a built-in property", (t) => {
  const scenario = given.the_file_will_hold_explore_with(t, {});
  when.a_cloud_run_starts(scenario, "constructor");
  then.it_was_refused(scenario, "no settings for the task 'constructor'");
});

test("when several settings are missing or invalid", (t) => {
  const scenario = given.the_file_will_hold_explore_with(t, {
    max_turns: 0,
    permission_mode: "bypassPermissions",
    allowed_tools: undefined,
  });
  when.a_cloud_run_starts(scenario, "explore");
  then.it_was_refused(scenario, "explore", "max_turns", "permission_mode", "allowed_tools");
  when.a_local_run_starts(scenario, "explore");
  then.it_was_refused(scenario, "explore", "max_turns", "permission_mode", "allowed_tools");
});

test("the refusal says where each broken setting is and why", (t) => {
  const scenario = given.the_file_will_hold_explore_with(t, {
    model: "two words",
    permission_mode: "bypassPermissions",
    allowed_tools: ["Read", " Bash"],
    max_turns: 0,
    max_turn: 5,
  });
  when.a_cloud_run_starts(scenario, "explore");
  then.it_was_refused_with(
    scenario,
    (file) =>
      `invalid Claude settings for explore in ${file}: model: must be a model id; ` +
      'permission_mode: Invalid option: expected one of "plan"|"acceptEdits"; ' +
      "allowed_tools[1]: must be a tool name on one line; " +
      'max_turns: Too small: expected number to be >=1; (report): Unrecognized key: "max_turn"',
  );
});

test("the refusal names the run whose model is broken", (t) => {
  const scenario = given.the_file_will_hold_explore_with(t, {
    model: { local: "two words", cloud: "opus" },
  });
  when.a_local_run_starts(scenario, "explore");
  then.it_was_refused_with(
    scenario,
    (file) => `invalid Claude settings for explore in ${file}: model.local: must be a model id`,
  );
});

test("when only one of the two runs has a model", (t) => {
  const scenario = given.the_file_will_hold_explore_with(t, { model: { local: "opus" } });
  when.a_local_run_starts(scenario, "explore");
  then.it_was_refused_with(
    scenario,
    (file) =>
      `invalid Claude settings for explore in ${file}: ` +
      "model: must be a model id, or one for `local` and one for `cloud`",
  );
});

test("when a setting is misspelled", (t) => {
  const scenario = given.the_file_will_hold_explore_with(t, { max_turn: 5 });
  when.a_cloud_run_starts(scenario, "explore");
  then.it_was_refused(scenario, "max_turn");
});

test("when a setting would break out of its line in the step output", (t) => {
  const scenario = given.the_file_will_hold_explore_with(t, { allowed_tools: ["Read\nmodel=x"] });
  when.a_cloud_run_starts(scenario, "explore");
  then.it_was_refused(scenario, "allowed_tools");
});

test("when the settings file is not valid JSON", (t) => {
  const scenario = given.the_file_will_say(t, "{");
  when.a_cloud_run_starts(scenario, "explore");
  then.it_was_refused(scenario, "settings.json", "JSON");
});

test("when the settings file is missing", () => {
  const scenario = given.the_file_will_be_missing();
  when.a_cloud_run_starts(scenario, "explore");
  then.it_was_refused(scenario, "settings.json", "ENOENT");
});
