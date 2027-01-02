import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";

test("a merged ticket that a bug ticket names as its cause counts as a defect", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}, {}, {}, {}]);
  given.bug_tickets(scenario, [{ repo: "acme/shop", body: "The cart is empty.\n\nCaused by #1" }]);
  await when.the_range_is_shown(scenario);
  then.the_defect_rate_is(scenario, 25);
});

test("a bug ticket can name its cause in another repo", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}, {}]);
  given.a_repo_with_records(scenario, "acme/blog", [{}, {}]);
  given.bug_tickets(scenario, [{ repo: "acme/blog", body: "caused by Acme/Shop#1" }]);
  await when.the_range_is_shown(scenario, { repo: "acme/shop" });
  then.the_defect_rate_is(scenario, 50);
});

test("a bug ticket that names several causes counts each, and a cause named twice counts once", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}, {}, {}, {}]);
  given.bug_tickets(scenario, [
    { repo: "acme/shop", body: "Caused by #1\nCaused by #2" },
    { repo: "acme/shop", body: "Caused by #1" },
    { repo: "acme/shop", body: null },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_defect_rate_is(scenario, 50);
});

test("a ticket mentioned without naming it as the cause is no defect", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}, {}]);
  given.bug_tickets(scenario, [
    { repo: "acme/shop", body: "Not caused by #1, see #2. Caused by #12\nCaused by\n#0" },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_defect_rate_is(scenario, 0);
});

test("a cause line counts only when it stands on its own", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}, {}, {}, {}]);
  given.bug_tickets(scenario, [
    { repo: "acme/shop", body: "Caused by #0 was ruled out" },
    { repo: "acme/shop", body: "Caused by #1. \r\nCaused by #2\r\nThe cart is empty." },
  ]);
  await when.the_range_is_shown(scenario);
  then.the_defect_rate_is(scenario, 50);
});

test("only bug tickets the repos' owners opened are searched, so a stranger's can't count", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}]);
  given.a_repo_with_records(scenario, "acme/blog", [{}]);
  given.a_repo_with_records(scenario, "globex/bot", [{}]);
  await when.the_range_is_shown(scenario);
  then.the_search_for_bug_tickets_is_limited_to_authors(scenario, ["acme", "globex"]);
});

test("the defect rate counts only merged tickets", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ outcome: "closed" }, {}, {}]);
  given.bug_tickets(scenario, [{ repo: "acme/shop", body: "Caused by #0\nCaused by #1" }]);
  await when.the_range_is_shown(scenario);
  then.the_defect_rate_is(scenario, 50);
});

test("a cause named without a repo is a ticket of the bug ticket's own repo", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}, {}]);
  given.a_repo_with_records(scenario, "acme/blog", [{}, {}]);
  given.bug_tickets(scenario, [{ repo: "acme/blog", body: "Caused by #1" }]);
  await when.the_range_is_shown(scenario, { repo: "acme/shop" });
  then.the_defect_rate_is(scenario, 0);
});

test("when earlier tickets exist, the defect rate is compared with as many of them", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}, {}, {}, {}]);
  given.bug_tickets(scenario, [{ repo: "acme/shop", body: "Caused by #0" }]);
  await when.the_range_is_shown(scenario, { last: 2 });
  then.the_defect_rate_is(scenario, 0);
  then.the_defect_rate_before_is(scenario, 50);
});

test("when no ticket merged, the defect rate is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{ outcome: "closed" }]);
  await when.the_range_is_shown(scenario);
  then.the_defect_rate_is(scenario, null);
});

test("when the bug tickets can't be searched, the defect rate is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}]);
  given.the_search_for_bug_tickets_fails(scenario, 403);
  await when.the_range_is_shown(scenario);
  then.the_defect_rate_is(scenario, null);
});

test("when the search for bug tickets can't be reached, the defect rate is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}]);
  given.the_search_for_bug_tickets_cannot_be_reached(scenario);
  await when.the_range_is_shown(scenario);
  then.the_defect_rate_is(scenario, null);
});

test("when more bug tickets exist than one search returns, the defect rate is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}]);
  given.more_bug_tickets_than_one_search_returns(scenario);
  await when.the_range_is_shown(scenario);
  then.the_defect_rate_is(scenario, null);
});

test("when the search for bug tickets times out partway, the defect rate is missing", async () => {
  const scenario = given.no_child_repos();
  given.a_repo_with_records(scenario, "acme/shop", [{}]);
  given.the_search_for_bug_tickets_times_out(scenario);
  await when.the_range_is_shown(scenario);
  then.the_defect_rate_is(scenario, null);
});

test("with no child repos, GitHub isn't searched and the defect rate is missing", async () => {
  const scenario = given.no_child_repos();
  await when.the_range_is_shown(scenario);
  then.the_search_for_bug_tickets_is_not_made(scenario);
  then.the_defect_rate_is(scenario, null);
});
