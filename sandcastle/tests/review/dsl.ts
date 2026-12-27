import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { prepareReview, publishReview } from "../../interface.ts";
import type {
  ReviewPreparation,
  ReviewPreparationDependencies,
  ReviewPreparationFailure,
  ReviewPreparationRequest,
  ReviewPublication,
  ReviewPublicationDependencies,
  ReviewPublicationFailure,
  ReviewPublicationRequest,
  ReviewRefusal,
  ReviewRunner,
  ReviewVerdict,
} from "../../interface.ts";

type LeftKind = "blocking" | "judgment" | "risk";

type Scenario = {
  toPrepare: ReviewPreparationRequest;
  toPublish: ReviewPublicationRequest;
  dependencies: ReviewPreparationDependencies & ReviewPublicationDependencies;
  preparation?: ReviewPreparation;
  publication?: ReviewPublication;
};

const notImplemented = (): never => assert.fail("not implemented");

export const given = {
  an_open_pr_will_be_reviewed: notImplemented as (t: TestContext) => Scenario,
  the_local_factory_will_review_it: notImplemented as (scenario: Scenario) => void,
  the_pr_will_link_the_ticket: notImplemented as (scenario: Scenario, title: string) => void,
  the_pr_will_change: notImplemented as (scenario: Scenario, path: string) => void,
  the_pr_will_target_the_branch_of_a_pr_that_changes: notImplemented as (
    scenario: Scenario,
    path: string,
  ) => void,
  the_pr_will_be_ready: notImplemented as (scenario: Scenario) => void,
  the_pr_will_be_in_the_repo: notImplemented as (scenario: Scenario, repo: string) => void,
  the_pr_will_not_exist: notImplemented as (scenario: Scenario) => void,
  the_pr_will_be_closed: notImplemented as (scenario: Scenario) => void,
  the_pr_will_be_merged: notImplemented as (scenario: Scenario) => void,
  the_pr_will_come_from_a_fork: notImplemented as (scenario: Scenario) => void,
  the_pr_will_carry: notImplemented as (scenario: Scenario, label: string) => void,
  github_will_fail: notImplemented as (scenario: Scenario, error: string) => void,
  github_will_fail_to_look_up_the_ticket: notImplemented as (
    scenario: Scenario,
    error: string,
  ) => void,

  an_agent_reviewed_a_draft_pr: notImplemented as (t: TestContext) => Scenario,
  it_will_be_a_dry_run: notImplemented as (scenario: Scenario) => void,
  the_agent_committed_a_fix_to: notImplemented as (scenario: Scenario, path: string) => void,
  the_agent_changed_the_brake_setting: notImplemented as (
    scenario: Scenario,
    setting: string,
  ) => void,
  the_agent_left: notImplemented as (scenario: Scenario, kind: LeftKind, note: string) => void,
  the_agent_found_unmet: notImplemented as (scenario: Scenario, criterion: string) => void,
  the_agent_left_uncommitted_changes: notImplemented as (scenario: Scenario) => void,
  the_agent_failed: notImplemented as (scenario: Scenario, error: string) => void,
  the_agent_answered: notImplemented as (scenario: Scenario, answer: string) => void,
  the_report_left_out: notImplemented as (scenario: Scenario, field: string) => void,
  the_report_did_not_list_the_fix: notImplemented as (scenario: Scenario) => void,
  the_report_listed_a_fix_nobody_committed: notImplemented as (scenario: Scenario) => void,
  the_report_listed_a_finding_as_fixed_and_left: notImplemented as (scenario: Scenario) => void,
  the_report_named_a_file_in_the_home_folder: notImplemented as (scenario: Scenario) => void,
  someone_pushed_during_the_review: notImplemented as (scenario: Scenario) => void,
  the_pr_was_closed_during_the_review: notImplemented as (scenario: Scenario) => void,
  github_will_refuse_the_push: notImplemented as (scenario: Scenario, error: string) => void,
  github_will_refuse_the_comment: notImplemented as (scenario: Scenario, error: string) => void,
  github_will_refuse_the_label: notImplemented as (scenario: Scenario, error: string) => void,
  github_will_refuse_the_draft_state: notImplemented as (scenario: Scenario, error: string) => void,
};

export const when = {
  async the_review_is_prepared(scenario: Scenario): Promise<void> {
    scenario.preparation = await prepareReview(scenario.toPrepare, scenario.dependencies);
  },

  async the_review_is_published(scenario: Scenario): Promise<void> {
    scenario.publication = await publishReview(scenario.toPublish, scenario.dependencies);
  },
};

export const outcome = {
  it_was_prepared_for_the_agent: notImplemented as (
    scenario: Scenario,
    runner: ReviewRunner,
  ) => void,
  it_was_refused: notImplemented as (scenario: Scenario, refusal: ReviewRefusal) => void,
  preparing_failed: notImplemented as (
    scenario: Scenario,
    failure: ReviewPreparationFailure,
  ) => void,
  the_agent_was_given_only_the_changes_to: notImplemented as (
    scenario: Scenario,
    path: string,
  ) => void,
  the_agent_was_given_the_base: notImplemented as (scenario: Scenario) => void,
  the_agent_was_given_the_tickets: notImplemented as (
    scenario: Scenario,
    ...titles: string[]
  ) => void,
  the_agent_was_told_there_is_no_ticket: notImplemented as (scenario: Scenario) => void,

  it_was_published: notImplemented as (scenario: Scenario, verdict: ReviewVerdict) => void,
  it_was_previewed_with_its_comment: notImplemented as (
    scenario: Scenario,
    verdict: ReviewVerdict,
  ) => void,
  publishing_failed: notImplemented as (
    scenario: Scenario,
    failure: ReviewPublicationFailure,
  ) => void,
  publishing_failed_for_an_invalid_report: notImplemented as (
    scenario: Scenario,
    error: string,
  ) => void,
  the_fix_was_pushed: notImplemented as (scenario: Scenario) => void,
  no_fix_was_pushed: notImplemented as (scenario: Scenario) => void,
  the_pr_got_comments_with: notImplemented as (scenario: Scenario, ...texts: string[]) => void,
  the_failure_note_links_the_run: notImplemented as (scenario: Scenario) => void,
  the_pr_got_no_comment: notImplemented as (scenario: Scenario) => void,
  the_pr_is: notImplemented as (scenario: Scenario, state: "draft" | "ready") => void,
  the_pr_carries_only: notImplemented as (scenario: Scenario, ...labels: string[]) => void,
};
