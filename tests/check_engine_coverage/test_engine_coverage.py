from tests.check_engine_coverage.dsl import given, then, when
from tests.workdir import Scenario


def test_when_engine_coverage_falls_below_the_baseline(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, baseline=80.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (7, 10)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["70.00%", "80.00%"])
    then.the_baseline_was(scenario, percent=80.0)


def test_when_engine_coverage_matches_the_baseline(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, baseline=70.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (7, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_no_test_loads_an_engine_file(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10, "use-cases/retro/post.ts": 30}, baseline=80.0)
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
        baseline=60.0,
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
        baseline=100.0,
        composition_roots=["retro-cli.ts"],
    )
    given.a_test_run_covering(scenario, covered={"a.ts": (10, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_an_entry_point_still_holds_logic(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10, "retro-cli.ts": 10}, baseline=100.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (10, 10)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["50.00%", "100.00%"])


def test_when_engine_coverage_rises(scenario: Scenario) -> None:
    given.an_engine(
        scenario,
        lines={"a.ts": 10, "retro-cli.ts": 10},
        baseline=80.0,
        composition_roots=["retro-cli.ts"],
    )
    given.a_test_run_covering(scenario, covered={"a.ts": (9, 10)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["80.00% -> 90.00%", "Stage it and commit again"])
    then.the_baseline_was(scenario, percent=90.0, composition_roots=["retro-cli.ts"])
    given.a_test_run_covering(scenario, covered={"a.ts": (9, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_engine_coverage_rises_over_a_baseline_without_spaces(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, baseline=80.0)
    given.a_baseline_written_without_spaces(scenario, percent=80.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (9, 10)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["80.00% -> 90.00%"])
    then.the_baseline_text_was(scenario, '{"line_percent":90.0,"composition_roots":[]}')


def test_when_ci_finds_coverage_above_the_baseline(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, baseline=80.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (9, 10)})
    when.the_check_runs_in_ci(scenario)
    then.it_passed(scenario)
    then.the_baseline_was(scenario, percent=80.0)


def test_when_a_commit_lowers_the_baseline(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, baseline=80.0)
    given.a_staged_baseline(scenario, percent=70.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (7, 10)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["80.00%", "70.00%", "may only rise"])


def test_when_a_commit_replaces_the_baseline_with_nan(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, baseline=80.0)
    given.a_staged_baseline(scenario, percent=float("nan"))
    given.a_test_run_covering(scenario, covered={"a.ts": (7, 10)})
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["80.00%", "may only rise"])


def test_when_ci_finds_a_branch_that_lowered_the_baseline(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, baseline=80.0)
    given.a_feature_branch_with_the_baseline(scenario, percent=70.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (7, 10)})
    when.the_check_runs_in_ci(scenario)
    then.it_failed(scenario, saying=["80.00%", "70.00%", "may only rise"])


def test_when_a_commit_raises_the_baseline(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, baseline=80.0)
    given.a_staged_baseline(scenario, percent=90.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (9, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_the_engine_tests_have_not_run(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, baseline=80.0)
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["sandcastle/coverage.lcov", "npm --prefix sandcastle test"])


def test_when_the_engine_tests_have_not_run_since_the_last_check(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, baseline=70.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (7, 10)})
    when.the_check_runs(scenario)
    then.it_passed(scenario)
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["no fresh sandcastle/coverage.lcov"])


def test_when_the_baseline_is_deleted(scenario: Scenario) -> None:
    given.an_engine(scenario, lines={"a.ts": 10}, baseline=80.0)
    given.a_test_run_covering(scenario, covered={"a.ts": (8, 10)})
    given.a_deleted_baseline(scenario)
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["sandcastle/coverage-baseline.json", "Restore it"])
