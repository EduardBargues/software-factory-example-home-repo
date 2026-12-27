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

test("when only one of the two runs has a model", (t) => {
  const scenario = given.the_file_will_hold_explore_with(t, { model: { local: "opus" } });
  when.a_local_run_starts(scenario, "explore");
  then.it_was_refused(scenario, "explore", "model");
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
