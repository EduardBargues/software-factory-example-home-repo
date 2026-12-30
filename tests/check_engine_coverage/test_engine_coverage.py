from tests.check_engine_coverage.dsl import given, then, when
from tests.workdir import Scenario


def test_when_engine_coverage_falls_below_the_floor(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 100}, floor=80.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (79, 100)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["79.00%", "80.00%"])


def test_when_engine_coverage_matches_the_floor(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=70.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (7, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_engine_coverage_is_above_the_floor(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=80.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (9, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)
    then.the_floor_was(scenario, floor=80.0)


def test_when_no_test_loads_an_engine_file(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10, "use-cases/retro/post.ts": 30}, floor=80.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (10, 10)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["25.00%", "80.00%"])


def test_when_tests_load_test_code_and_files_outside_the_engine(scenario: Scenario) -> None:
    given.an_engine(
        scenario,
        lines={
            "a.ts": 10,
            "a.test.ts": 10,
            "tests/retro/post.ts": 10,
            "task-skills/dsl.ts": 10,
            "task-skills/skills-dsl.ts": 10,
            "tests/fakes/github.ts": 10,
        },
        floor=60.0,
    )
    given.a_test_run_covering(
        scenario,
        covered={
            "a.ts": (5, 10),
            "tests/retro/post.ts": (10, 10),
            "task-skills/dsl.ts": (10, 10),
            "task-skills/skills-dsl.ts": (10, 10),
            "tests/fakes/github.ts": (10, 10),
            "../../tmp/fake.ts": (90, 90),
        },
    )
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["50.00%"])


def test_when_a_composition_root_is_not_covered(scenario: Scenario) -> None:
    given.an_engine(
        scenario,
        lines={"a.ts": 10, "retro-cli.ts": 10},
        floor=100.0,
        composition_roots=["retro-cli.ts"],
    )
    given.a_test_run_covering(scenario, covered={"a.ts": (10, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_an_entry_point_still_holds_logic(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10, "retro-cli.ts": 10}, floor=100.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (10, 10)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["50.00%", "100.00%"])


def test_when_a_change_leaves_more_than_a_tenth_of_its_lines_uncovered(
    scenario: Scenario,
) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=50.0)
    given.a_change_that_writes(scenario, lines={"a.ts": 110})
    given.a_test_run_covering(scenario, covered={"a.ts": (99, 110)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["89.00%", "changed engine lines", "90%"])


def test_when_ci_finds_committed_changed_lines_uncovered(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 90}, floor=50.0)
    given.a_committed_change_on_a_feature_branch(scenario, lines={"b.ts": 10})
    given.a_test_run_covering(scenario, covered={"a.ts": (90, 90)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["0.00%", "changed engine lines"])


def test_when_a_change_also_writes_outside_the_engine(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=50.0)
    given.a_change_that_writes(scenario, lines={"a.ts": 20, "../tool.py": 10})
    given.a_test_run_covering(scenario, covered={"a.ts": (20, 20)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_change_covers_nine_in_ten_of_its_lines(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=50.0)
    given.a_change_that_writes(scenario, lines={"a.ts": 20})
    given.a_test_run_covering(scenario, covered={"a.ts": (19, 20)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_change_adds_a_file_no_test_loads(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 90}, floor=50.0)
    given.a_change_that_writes(scenario, lines={"b.ts": 10})
    given.a_test_run_covering(scenario, covered={"a.ts": (90, 90)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["0.00%", "changed engine lines"])


def test_when_a_change_adds_uncovered_composition_roots_and_test_code(
    scenario: Scenario,
) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=50.0, composition_roots=["retro-cli.ts"])
    given.a_change_that_writes(scenario, lines={"retro-cli.ts": 10, "tests/fakes/github.ts": 10})
    given.a_test_run_covering(scenario, covered={"a.ts": (10, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_change_deletes_covered_code_with_its_tests(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10, "a.test.ts": 5, "b.ts": 10}, floor=90.0)
    given.a_change_that_deletes(scenario, "a.ts", "a.test.ts")
    given.a_test_run_covering(scenario, covered={"b.ts": (9, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_commit_lowers_the_floor(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=80.0)
    given.a_staged_floor(scenario, floor=70.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (7, 10)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["80.00%", "70.00%", "can't be lowered"])


def test_when_a_commit_replaces_the_floor_with_nan(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=80.0)
    given.a_staged_floor(scenario, floor=float("nan"))
    given.a_test_run_covering(scenario, covered={"a.ts": (7, 10)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["80.00%", "can't be lowered"])


def test_when_a_branch_commits_a_lower_floor(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=80.0)
    given.a_feature_branch_with_the_floor(scenario, floor=70.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (7, 10)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["80.00%", "70.00%", "can't be lowered"])


def test_when_a_commit_raises_the_floor(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=80.0)
    given.a_staged_floor(scenario, floor=90.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (9, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_the_engine_tests_have_not_run(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=80.0)
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["sandcastle/coverage.lcov", "npm --prefix sandcastle test"])


def test_when_the_engine_tests_have_not_run_since_the_last_check(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=70.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (7, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["no fresh sandcastle/coverage.lcov"])


def test_when_the_floor_is_deleted(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, floor=80.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (8, 10)})
    given.a_deleted_floor(scenario)
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["sandcastle/coverage-floor.json", "Restore it"])


def test_when_the_floor_replaces_a_rising_baseline(scenario: Scenario) -> None:
    given.an_engine_with_a_rising_baseline(scenario, lines={"a.ts": 10})
    given.a_floor_that_replaces_the_baseline(scenario, floor=90.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (9, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)
