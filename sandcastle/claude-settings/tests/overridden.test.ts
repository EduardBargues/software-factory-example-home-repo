import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

test("when a developer overrides the model and the turn limit", () => {
  const scenario = given.the_hubs_file_will_be_read();
  given.the_developer_will_set(scenario, "SANDCASTLE_IMPLEMENT_MODEL", "opus");
  given.the_developer_will_set(scenario, "SANDCASTLE_IMPLEMENT_MAX_TURNS", "12");
  when.a_local_run_starts(scenario, "implement");
  then.claude_got(scenario, { model: "opus", maxTurns: 12, permissionMode: "acceptEdits" });
});

test("when a developer overrides another task's settings", () => {
  const scenario = given.the_hubs_file_will_be_read();
  given.the_developer_will_set(scenario, "SANDCASTLE_IMPLEMENT_MODEL", "opus");
  when.a_local_run_starts(scenario, "review");
  then.claude_got(scenario, { model: "claude-opus-5-6" });
});

test("when a developer sets a turn limit for explore, which has no override", () => {
  const scenario = given.the_hubs_file_will_be_read();
  given.the_developer_will_set(scenario, "SANDCASTLE_EXPLORE_MAX_TURNS", "12");
  when.a_local_run_starts(scenario, "explore");
  then.claude_got(scenario, { maxTurns: 40 });
});

test("when an override is not a turn limit", () => {
  const scenario = given.the_hubs_file_will_be_read();
  given.the_developer_will_set(scenario, "SANDCASTLE_REVIEW_MAX_TURNS", "lots");
  when.a_local_run_starts(scenario, "review");
  then.it_was_refused(scenario, "SANDCASTLE_REVIEW_MAX_TURNS", "'lots'");
});

test("when an override is not a model id", () => {
  const scenario = given.the_hubs_file_will_be_read();
  given.the_developer_will_set(scenario, "SANDCASTLE_EXPLORE_MODEL", "two words");
  when.a_local_run_starts(scenario, "explore");
  then.it_was_refused_with(
    scenario,
    () => "invalid SANDCASTLE_EXPLORE_MODEL 'two words': must be a model id",
  );
});

test("when an override breaks two rules of a turn limit", () => {
  const scenario = given.the_hubs_file_will_be_read();
  given.the_developer_will_set(scenario, "SANDCASTLE_RETRO_MAX_TURNS", "-1e20");
  when.a_local_run_starts(scenario, "retro");
  then.it_was_refused_with(
    scenario,
    () =>
      "invalid SANDCASTLE_RETRO_MAX_TURNS '-1e20': " +
      "Too small: expected int to be >=-9007199254740991; Too small: expected number to be >=1",
  );
});

test("when an override leaves the model empty", () => {
  const scenario = given.the_hubs_file_will_be_read();
  given.the_developer_will_set(scenario, "SANDCASTLE_RETRO_MODEL", "");
  when.a_local_run_starts(scenario, "retro");
  then.it_was_refused(scenario, "SANDCASTLE_RETRO_MODEL");
});
