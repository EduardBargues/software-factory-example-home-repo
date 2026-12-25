import { test } from "node:test";
import { given, when, outcome as then } from "../dsl.ts";

test("when a developer dry-runs retro, it prints the report and files nothing", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_propose_a_change(s);
  await when.the_developer_dry_runs_retro(s);
  then.it_exited_with(s, 0);
  then.the_pr_was_read_from(s, []);
  then.it_printed(s, "===== RETRO REPORT (PR #9) =====");
  then.it_printed(s, "### Lint bans bare except");
  then.it_printed(s, "\n## Missing runs\nNone.\n");
  then.it_reported(s, "[retro] dry run — filed nothing.");
  then.nothing_was_filed(s);
  then.the_run_was_recorded(s, { outcome: "report", detail: "1 proposals", posted: false });
  then.the_transcript_was_kept(s);
});

test("when a run of the cycle is missing, the dry run names it", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.a_run_will_have_expired(s);
  await when.the_developer_dry_runs_retro(s);
  then.it_printed(s, "\n## Missing runs\n- run-implement-7-2-1: the artifact expired\n");
  then.nothing_was_filed(s);
});

test("when a developer posts a retro, it files the retro ticket", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.github_will_hold(s, {
    repo: "owner/child",
    number: 40,
    title: "Seen before",
    labels: ["retro", "impact:low", "effort:S"],
  });
  given.the_agent_will_propose(s, {}, { title: "Seen before" });
  await when.the_developer_posts_the_retro(s);
  then.it_exited_with(s, 0);
  then.it_reported(
    s,
    [
      "[retro] filed https://github.com/owner/child/issues/101",
      "  - https://github.com/owner/child/issues/100",
      "  - https://github.com/owner/child/issues/40 (seen before: commented)",
    ].join("\n"),
  );
  then.the_run_was_recorded(s, {
    outcome: "report",
    detail: "filed https://github.com/owner/child/issues/101 with 1 sub-issues, 1 seen before",
    posted: true,
  });
});

test("when a developer names the repo, retro reads the PR there", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  await when.the_developer_dry_runs_retro(s, "owner/child");
  then.it_exited_with(s, 0);
  then.the_pr_was_read_from(s, ["-R", "owner/child"]);
});

test("when nothing is configured, the agent runs read-only with the default limits", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  await when.the_developer_dry_runs_retro(s);
  then.the_agent_ran(s, { model: "claude-opus-5-6", turns: 80 });
  then.the_sandbox_held_only(s, { CLAUDE_CODE_OAUTH_TOKEN: "oauth-token" });
});

test("when the environment overrides the model, turns and prompt, the agent runs with them", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_environment_will_hold(s, {
    ANTHROPIC_API_KEY: "api-key",
    SANDCASTLE_RETRO_MODEL: "another-model",
    SANDCASTLE_RETRO_MAX_TURNS: "5",
    SANDCASTLE_PROMPT: "/prompts/other.md",
  });
  await when.the_developer_dry_runs_retro(s);
  then.the_agent_ran(s, { model: "another-model", turns: 5, prompt: "/prompts/other.md" });
  then.the_sandbox_held_only(s, { ANTHROPIC_API_KEY: "api-key" });
});

test("when the environment names the repo and its config folder, retro works there", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_environment_will_name_the_repo_and_its_config_folder(s);
  await when.the_developer_dry_runs_retro(s);
  then.the_agent_ran(s, { model: "claude-opus-5-6", turns: 80 });
  then.the_run_was_recorded(s, { outcome: "report", detail: "0 proposals", posted: false });
});

test("when only the .env file holds a credential, the agent runs with it", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_environment_will_hold(s, {});
  given.the_env_file_will_hold(s, "ANTHROPIC_API_KEY=file-key\n");
  await when.the_developer_dry_runs_retro(s);
  then.it_exited_with(s, 0);
  then.the_sandbox_held_only(s, { ANTHROPIC_API_KEY: "file-key" });
});

test("when there is no credential, retro stops before the agent runs", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_environment_will_hold(s, {});
  await when.the_developer_dry_runs_retro(s);
  then.it_exited_with(s, 3);
  then.it_reported(s, "[retro] No sandbox credential found.");
  then.no_agent_ran(s);
  then.the_run_was_recorded(s, { outcome: "failure", detail: "exited with code 3", posted: false });
});

test("when the PR can't be read, retro stops and records no run", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.github_will_refuse_to(s, "read the PR", "no pull requests found");
  await when.the_developer_dry_runs_retro(s);
  then.it_exited_with(s, 1);
  then.it_reported(s, "no pull requests found");
  then.no_run_was_recorded(s);
});

test("when the agent crashes, the run is recorded as a failure", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_will_crash(s, "idle timeout");
  await when.the_developer_posts_the_retro(s);
  then.it_exited_with(s, 1);
  then.it_reported(s, "idle timeout");
  then.nothing_was_filed(s);
  then.the_run_was_recorded(s, { outcome: "failure", detail: "exited with code 1", posted: false });
});

test("when the agent's session is lost, the run is recorded without its transcript", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_agent_session_will_be_lost(s);
  await when.the_developer_dry_runs_retro(s);
  then.it_exited_with(s, 0);
  then.it_reported(s, "[retro] transcript not kept: could not read the session (ENOENT");
  then.the_run_was_recorded(s, { outcome: "report", detail: "0 proposals", posted: false });
  then.no_transcript_was_kept(s);
});

test("when the .env file holds settings, the agent runs with them", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_env_file_will_hold(
    s,
    "SANDCASTLE_RETRO_MODEL=file-model\nSANDCASTLE_RETRO_MAX_TURNS=7\nSANDCASTLE_PROMPT=/prompts/file.md\n",
  );
  await when.the_developer_dry_runs_retro(s);
  then.the_agent_ran(s, { model: "file-model", turns: 7, prompt: "/prompts/file.md" });
});

test("when the shell and the .env file both name a model, the shell's wins", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_environment_will_hold(s, {
    ANTHROPIC_API_KEY: "api-key",
    SANDCASTLE_RETRO_MODEL: "shell-model",
  });
  given.the_env_file_will_hold(s, "SANDCASTLE_RETRO_MODEL=file-model\n");
  await when.the_developer_dry_runs_retro(s);
  then.the_agent_ran(s, { model: "shell-model", turns: 80 });
});

test("when settings are empty, the agent runs with the defaults", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  given.the_environment_will_hold(s, {
    ANTHROPIC_API_KEY: "api-key",
    SANDCASTLE_RETRO_MODEL: "",
    SANDCASTLE_RETRO_MAX_TURNS: "",
    SANDCASTLE_TARGET_REPO: "",
    SANDCASTLE_CONFIG_DIR: "",
    SANDCASTLE_PROMPT: "",
  });
  await when.the_developer_dry_runs_retro(s);
  then.the_agent_ran(s, { model: "claude-opus-5-6", turns: 80 });
  then.the_run_was_recorded(s, { outcome: "report", detail: "0 proposals", posted: false });
});

for (const turns of ["abc", "0", "-5", "2.5"]) {
  test("when the turn limit is not a positive whole number, retro stops before asking GitHub", async (t) => {
    const s = given.the_pr_will_be_closed(t);
    given.the_environment_will_hold(s, {
      ANTHROPIC_API_KEY: "api-key",
      SANDCASTLE_RETRO_MAX_TURNS: turns,
    });
    await when.the_developer_posts_the_retro(s);
    then.it_exited_with(s, 2);
    then.it_reported_only(
      s,
      `[retro] SANDCASTLE_RETRO_MAX_TURNS must be a positive whole number, not "${turns}"\n`,
    );
    then.github_was_not_asked(s);
    then.no_agent_ran(s);
    then.no_run_was_recorded(s);
  });
}

test("when a developer's request was refused, retro says why and does nothing", async (t) => {
  const s = given.the_pr_will_be_closed(t);
  await when.the_developer_runs_a_refused_retro(s, "Unknown argument: --force");
  then.it_exited_with(s, 2);
  then.it_reported_only(s, "Unknown argument: --force\n");
  then.github_was_not_asked(s);
  then.no_agent_ran(s);
  then.no_run_was_recorded(s);
});
