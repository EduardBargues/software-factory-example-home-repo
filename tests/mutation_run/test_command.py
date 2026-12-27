from tests.mutation_run.dsl import given, then, when
from tests.workdir import Scenario

ONE_SURVIVOR = """\
Mutation score: 50% (1 of 2 mutants caught)

src/shop/price.py:2 no test caught this
--- src/shop/price.py
+++ src/shop/price.py
@@ -1,2 +1,2 @@
 def total(price: int) -> int:
-    return price + 21
+    return price + 22
"""
NEVER_RUN = """\
Mutation score: 0% (0 of 2 mutants caught)

src/shop/price.py:2 no test runs this
--- src/shop/price.py
+++ src/shop/price.py
@@ -1,2 +1,2 @@
 def total(price: int) -> int:
-    return price + 21
+    return price - 21

src/shop/price.py:2 no test runs this
--- src/shop/price.py
+++ src/shop/price.py
@@ -1,2 +1,2 @@
 def total(price: int) -> int:
-    return price + 21
+    return price + 22
"""
BOTH_LANGUAGES = """\
Mutation score: 0% (0 of 3 mutants caught)

sandcastle/price.ts:2 no test caught this
--- sandcastle/price.ts
+++ sandcastle/price.ts
@@ -1,3 +1,3 @@
 export function total(price: number): number {
-  return price + 21;
+  return price - 21;
 }

src/shop/price.py:2 no test caught this
--- src/shop/price.py
+++ src/shop/price.py
@@ -1,2 +1,2 @@
 def total(price: int) -> int:
-    return price + 21
+    return price - 21

src/shop/price.py:2 no test caught this
--- src/shop/price.py
+++ src/shop/price.py
@@ -1,2 +1,2 @@
 def total(price: int) -> int:
-    return price + 21
+    return price + 22
"""


def test_when_a_mutant_survives(scenario: Scenario) -> None:
    given.a_changed_line_some_tests_check(scenario)
    when.the_command_runs(scenario)
    then.it_printed(scenario, ONE_SURVIVOR)


def test_when_no_test_runs_the_mutants(scenario: Scenario) -> None:
    given.a_changed_file_no_test_runs(scenario)
    when.the_command_runs(scenario)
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
    when.the_command_runs(scenario)
    then.it_printed(scenario, "Nothing to grade: no changed code that coverage counts\n")


def test_when_the_command_fails(scenario: Scenario) -> None:
    given.python_tests_that_already_fail(scenario)
    when.the_command_runs(scenario)
    then.it_exited_with_an_error(
        scenario,
        saying=["Mutation run failed: the tests already fail\n", "assert total(100) == 5"],
    )


def test_when_python_and_engine_mutants_survive(scenario: Scenario) -> None:
    given.a_changed_python_line_and_engine_line_no_test_checks(scenario)
    when.the_command_runs(scenario)
    then.it_printed(scenario, BOTH_LANGUAGES)


def test_when_the_engine_run_fails(scenario: Scenario) -> None:
    given.an_engine_change_without_its_packages(scenario)
    when.the_command_runs(scenario)
    then.it_exited_with_an_error(
        scenario, saying=["Mutation run failed: StrykerJS failed\n", "Cannot find module"]
    )
