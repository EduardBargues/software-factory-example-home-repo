import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

const READ_ONLY = {
  permissionMode: "plan",
  allowedTools: ["Read", "Grep", "Glob", "Skill"],
  deniedTools: ["Bash", "Edit", "Write", "WebFetch", "WebSearch", "NotebookEdit"],
} as const;

const IMPLEMENT = {
  permissionMode: "acceptEdits",
  allowedTools: ["Read", "Grep", "Glob", "Edit", "Write", "Bash", "Skill"],
  deniedTools: ["WebFetch", "WebSearch"],
  maxTurns: 250,
} as const;

const REVIEW = { ...IMPLEMENT, allowedTools: [...IMPLEMENT.allowedTools, "Agent"] };

test("when explore runs, both runs get the same settings", () => {
  const scenario = given.the_hubs_file_will_be_read();
  when.a_local_run_starts(scenario, "explore");
  then.claude_got(scenario, { ...READ_ONLY, model: "claude-haiku-5-5", maxTurns: 40 });
  when.a_cloud_run_starts(scenario, "explore");
  then.claude_got(scenario, { ...READ_ONLY, model: "claude-haiku-5-5", maxTurns: 40 });
});

test("when implement runs, only the model differs between the runs", () => {
  const scenario = given.the_hubs_file_will_be_read();
  when.a_local_run_starts(scenario, "implement");
  then.claude_got(scenario, { ...IMPLEMENT, model: "claude-opus-5-6" });
  when.a_cloud_run_starts(scenario, "implement");
  then.claude_got(scenario, { ...IMPLEMENT, model: "claude-sonnet-5-6" });
});

test("when review runs, only the model differs between the runs", () => {
  const scenario = given.the_hubs_file_will_be_read();
  when.a_local_run_starts(scenario, "review");
  then.claude_got(scenario, { ...REVIEW, model: "claude-opus-5-6" });
  when.a_cloud_run_starts(scenario, "review");
  then.claude_got(scenario, { ...REVIEW, model: "claude-sonnet-5-6" });
});

test("when retro runs, both runs get the same settings", () => {
  const scenario = given.the_hubs_file_will_be_read();
  when.a_local_run_starts(scenario, "retro");
  then.claude_got(scenario, { ...READ_ONLY, model: "claude-opus-5-6", maxTurns: 80 });
  when.a_cloud_run_starts(scenario, "retro");
  then.claude_got(scenario, { ...READ_ONLY, model: "claude-opus-5-6", maxTurns: 80 });
});
