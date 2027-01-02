from tests.mutation_run.dsl import REFUND, STOCK, given, then, when
from tests.workdir import Scenario

ONE_SURVIVOR = """\
Mutation score: 50% (1 of 2 mutants caught)

src/shop/price.py: 50% (1 of 2), before the change 50% (1 of 2)

src/shop/price.py:2 no test caught this (new)
--- src/shop/price.py
+++ src/shop/price.py
@@ -1,2 +1,2 @@
 def total(price: int) -> int:
-    return price + 21
+    return price + 22
"""
NEVER_RUN = """\
Mutation score: 0% (0 of 2 mutants caught)

src/shop/price.py: 0% (0 of 2), before the change 0% (0 of 2)

src/shop/price.py:2 no test runs this (new)
--- src/shop/price.py
+++ src/shop/price.py
@@ -1,2 +1,2 @@
 def total(price: int) -> int:
-    return price + 21
+    return price - 21

src/shop/price.py:2 no test runs this (new)
--- src/shop/price.py
+++ src/shop/price.py
@@ -1,2 +1,2 @@
 def total(price: int) -> int:
-    return price + 21
+    return price + 22
"""
BOTH_LANGUAGES = """\
Mutation score: 0% (0 of 4 mutants caught)

sandcastle/price.ts: 0% (0 of 2), before the change 0% (0 of 2)
src/shop/price.py: 0% (0 of 2), before the change 0% (0 of 2)

sandcastle/price.ts:1 no test caught this (new)
--- sandcastle/price.ts
+++ sandcastle/price.ts
@@ -1,3 +1 @@
-export function total(price: number): number {
-  return price + 21;
-}
+export function total(price: number): number {}

sandcastle/price.ts:2 no test caught this (new)
--- sandcastle/price.ts
+++ sandcastle/price.ts
@@ -1,3 +1,3 @@
 export function total(price: number): number {
-  return price + 21;
+  return price - 21;
 }

src/shop/price.py:2 no test caught this (new)
--- src/shop/price.py
+++ src/shop/price.py
@@ -1,2 +1,2 @@
 def total(price: int) -> int:
-    return price + 21
+    return price - 21

src/shop/price.py:2 no test caught this (new)
--- src/shop/price.py
+++ src/shop/price.py
@@ -1,2 +1,2 @@
 def total(price: int) -> int:
-    return price + 21
+    return price + 22
"""


def test_when_a_mutant_survives(scenario: Scenario) -> None:
    given.a_changed_line_some_tests_check(scenario)
    when.the_command_runs(scenario, "--touched-files")
    then.it_printed(scenario, ONE_SURVIVOR)


def test_when_no_test_runs_the_mutants(scenario: Scenario) -> None:
    given.a_changed_file_no_test_runs(scenario)
    when.the_command_runs(scenario, "--touched-files")
    then.it_printed(scenario, NEVER_RUN)


def test_when_no_mutant_survives(scenario: Scenario) -> None:
    given.a_changed_line_every_test_checks(scenario)
    when.the_command_runs(scenario)
    then.it_printed(scenario, "Mutation score: 100% (2 of 2 mutants caught)\n")


def test_when_the_command_grades_the_whole_repo(scenario: Scenario) -> None:
    given.no_base_commit(scenario)
    when.the_command_runs(scenario, "--all")
    then.it_printed(scenario, "Mutation score: 100% (2 of 2 mutants caught)\n")


def test_when_there_is_nothing_to_grade(scenario: Scenario) -> None:
    given.no_code_change(scenario)
    when.the_command_runs(scenario, "--touched-files")
    then.it_printed(scenario, "Nothing to grade: no changed code that coverage counts\n")


def test_when_the_command_fails(scenario: Scenario) -> None:
    given.python_tests_that_already_fail(scenario)
    when.the_command_runs(scenario, "--touched-files")
    then.it_exited_with_an_error(
        scenario,
        saying=["Mutation run failed: the tests already fail\n", "assert total(100) == 5"],
    )
    assert not scenario.outcome.output.endswith("\n\n")


def test_when_python_and_engine_mutants_survive(scenario: Scenario) -> None:
    given.a_changed_python_line_and_engine_line_no_test_checks(scenario)
    when.the_command_runs(scenario, "--touched-files")
    then.it_printed(scenario, BOTH_LANGUAGES)


def test_when_the_engine_run_fails(scenario: Scenario) -> None:
    given.an_engine_change_without_its_packages(scenario)
    when.the_command_runs(scenario, "--touched-files")
    then.it_exited_with_an_error(
        scenario, saying=["Mutation run failed: StrykerJS failed\n", "Cannot find module"]
    )


def test_the_whole_repo_report_marks_no_gap_as_new_or_old(scenario: Scenario) -> None:
    given.an_unchanged_line_no_test_checks(scenario)
    when.the_command_runs(scenario, "--all")
    assert "src/shop/price.py:6 no test caught this\n" in scenario.outcome.output


def test_the_report_says_which_file_the_branch_added(scenario: Scenario) -> None:
    given.an_untracked_file_no_test_runs(scenario)
    when.the_command_runs(scenario, "--touched-files")
    assert (
        "\n\nsrc/shop/stock.py: 0% (0 of 2), no earlier score: the branch added it\n\n"
        "src/shop/stock.py:2 no test runs this (new)\n"
    ) in scenario.outcome.output
    assert "No earlier score" not in scenario.outcome.output


def test_the_report_shows_once_why_the_earlier_run_failed(scenario: Scenario) -> None:
    scenario.write({str(STOCK): REFUND})
    given.a_changed_line_every_test_checks(scenario)
    STOCK.write_text(REFUND.replace("21", "22"), encoding="utf-8")
    when.the_command_runs(scenario, "--touched-files")
    output = scenario.outcome.output
    assert scenario.outcome.code == 0
    assert "price.py: 100% (2 of 2), no earlier score: the earlier tests fail\n" in output
    assert "stock.py: 0% (0 of 2), no earlier score: the earlier tests fail\n" in output
    assert output.count("\n\nNo earlier score: the earlier tests fail\n") == 1
    assert "\n\n\n" not in output
    assert output.count("AssertionError: assert 105 == 121") == 1


def test_the_command_grades_only_the_changed_lines_by_default(scenario: Scenario) -> None:
    given.a_changed_line_beside_an_unchanged_one_no_test_checks(scenario)
    when.the_command_runs(scenario)
    then.it_printed(scenario, "Mutation score: 100% (2 of 2 mutants caught)\n")


def test_the_report_marks_an_old_gap(scenario: Scenario) -> None:
    given.an_engine_change_that_only_deletes_code(scenario)
    when.the_command_runs(scenario, "--touched-files")
    assert "sandcastle/price.ts:2 no test caught this (old)\n" in scenario.outcome.output
