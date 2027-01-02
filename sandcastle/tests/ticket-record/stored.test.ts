import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("when a repo has no records yet, the metrics branch is created holding only them", async (t) => {
  const scenario = given.a_merged_pr(t, { ticket: 184, pr: 193 });
  await when.the_ticket_is_recorded(scenario);
  then.the_records_are_for(scenario, [193]);
  then.the_metrics_branch_holds_only_the_records(scenario);
  then.main_is_unchanged(scenario);
});

test("when a repo has records, the new one is added after them", async (t) => {
  const scenario = given.a_merged_pr(t, { ticket: 184, pr: 193 });
  given.records_for(scenario, [170, 181]);
  await when.the_ticket_is_recorded(scenario);
  then.the_records_are_for(scenario, [170, 181, 193]);
  then.main_is_unchanged(scenario);
});

test("when a PR is recorded again, its record is replaced and the others are kept", async (t) => {
  const scenario = given.a_merged_pr(t, { ticket: 184, pr: 193 });
  given.records_for(scenario, [170, 193, 195]);
  given.a_kept_run(scenario, "implement", { dollars: 0.7 });
  await when.the_ticket_is_recorded(scenario);
  then.the_records_are_for(scenario, [170, 193, 195]);
  then.the_stored_record_cost(scenario, 193, 0.7);
});

test("when a stored record is damaged, recording fails and changes nothing", async (t) => {
  const scenario = given.a_merged_pr(t, { ticket: 184, pr: 193 });
  given.the_stored_records_are(scenario, '{"ticket":169}\n');
  await when.the_ticket_is_recorded(scenario);
  then.the_stored_records_were_unreadable(scenario, /finished_at/);
  then.the_stored_records_still_are(scenario, '{"ticket":169}\n');
});

test("when GitHub won't send a records file this big, recording fails and changes nothing", async (t) => {
  const scenario = given.a_merged_pr(t, { ticket: 184, pr: 193 });
  const tooBig = "\n".repeat(1024 * 1024 + 1);
  given.the_stored_records_are(scenario, tooBig);
  await when.the_ticket_is_recorded(scenario);
  then.github_failed(scenario, "GitHub did not send the contents of ticket-records.jsonl");
  then.the_stored_records_still_are(scenario, tooBig);
});

test("when another record lands at the same moment, recording fails and loses nothing", async (t) => {
  const scenario = given.a_merged_pr(t, { ticket: 184, pr: 193 });
  given.records_for(scenario, [170]);
  given.a_record_lands_at_the_same_moment(scenario, 181);
  await when.the_ticket_is_recorded(scenario);
  then.github_failed(scenario, "409 ticket-records.jsonl does not match");
  then.the_records_are_for(scenario, [170, 181]);
});

test("kept runs are downloaded into the temp folder and leave nothing behind", async (t) => {
  const scenario = given.a_merged_pr(t);
  given.a_kept_run(scenario, "implement", { dollars: 0.7 });
  const scratch = mkdtempSync(join(tmpdir(), "record-"));
  const saved = process.env.TMPDIR;
  t.after(() => {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
    rmSync(scratch, { recursive: true });
  });
  process.env.TMPDIR = scratch;
  await when.the_ticket_is_recorded(scenario);
  then.the_stored_record_cost(scenario, 9, 0.7);
  const folders = scenario.gh.downloadedInto();
  assert.equal(folders.length, 1);
  assert.ok(
    folders.every((folder) => folder.startsWith(`${scratch}${sep}`)),
    folders.join(),
  );
  assert.deepEqual(readdirSync(scratch), []);
});
