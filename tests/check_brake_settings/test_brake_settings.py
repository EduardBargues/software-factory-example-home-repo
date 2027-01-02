import pytest

from tests.check_brake_settings.dsl import given, then, when
from tests.workdir import Scenario

FLOOR = "tool.coverage.report.fail_under"


@pytest.mark.parametrize("floor", ["79", "79.99", "0", "-1", "nan", "true", '"90"', "101", "inf"])
def test_when_the_coverage_floor_is_lowered_or_not_a_percentage(
    scenario: Scenario, floor: str
) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "fail_under = 80", f"fail_under = {floor}")
    when.the_check_runs(scenario)
    then.it_refused_naming(scenario, FLOOR)


def test_when_the_coverage_floor_is_removed(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "fail_under = 80\n", "")
    when.the_check_runs(scenario)
    then.it_refused_naming(scenario, FLOOR)


def test_when_the_coverage_floor_is_rewritten_without_raising_it(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "fail_under = 80", "fail_under = 80.0")
    when.the_check_runs(scenario)
    then.it_refused_naming(scenario, FLOOR)


@pytest.mark.parametrize("floor", ["81", "80.5", "100"])
def test_when_the_coverage_floor_is_raised(scenario: Scenario, floor: str) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "fail_under = 80", f"fail_under = {floor}")
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize("floor", ["10", "0.5"])
def test_when_a_first_coverage_floor_is_added(scenario: Scenario, floor: str) -> None:
    given.a_repo_with(scenario, "[tool.coverage.report]\n")
    given.the_agent_will_write(scenario, f"[tool.coverage.report]\nfail_under = {floor}\n")
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize(
    ("old", "new", "setting"),
    [
        ("line-length = 100", "line-length = 200", "tool.ruff.line-length"),
        ('["ANN"]', '["ANN", "S"]', 'tool.ruff.lint.per-file-ignores."tests/*"'),
        ("strict = true", "strict = false", "tool.mypy.strict"),
        ("strict = true", "strict = 1", "tool.mypy.strict"),
        ("_explicit = false", "_explicit = true", "tool.mypy.overrides"),
        ("min_confidence = 60", "min_confidence = 100", "tool.vulture.min_confidence"),
        ("--cov=child", "", "tool.pytest.ini_options.addopts"),
        ("branch = true", "branch = false", "tool.coverage.run.branch"),
        (', "child.adapters.github"', "", "tool.importlinter.contracts"),
    ],
)
def test_when_another_brake_setting_changes(
    scenario: Scenario, old: str, new: str, setting: str
) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, old, new)
    when.the_check_runs(scenario)
    then.it_refused_naming(scenario, setting)


def test_when_a_brake_setting_is_removed(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "strict = true\n", "")
    when.the_check_runs(scenario)
    then.it_refused_naming(scenario, "tool.mypy.strict")


def test_when_a_brake_setting_is_added(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "[tool.mypy]", '[tool.mypy]\nexclude = ["src"]')
    when.the_check_runs(scenario)
    then.it_refused_naming(scenario, "tool.mypy.exclude")


def test_when_the_agent_leaves_invalid_toml(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_write(scenario, "[tool.mypy\n")
    when.the_check_runs(scenario)
    then.it_refused_naming(scenario, "every setting: pyproject.toml is not valid TOML")


def test_when_a_raised_floor_comes_with_other_changes(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "fail_under = 80", "fail_under = 90")
    given.the_agent_will_replace(scenario, "strict = true", "strict = false")
    given.the_agent_will_replace(scenario, "branch = true", "branch = false")
    when.the_check_runs(scenario)
    then.it_refused_naming(scenario, "tool.coverage.run.branch", "tool.mypy.strict")


def test_when_the_pyproject_is_deleted(scenario: Scenario) -> None:
    given.a_repo_with(scenario, "[tool.mypy]\nstrict = true\n")
    given.the_agent_will_delete_the_pyproject(scenario)
    when.the_check_runs(scenario)
    then.it_refused_naming(scenario, "tool.mypy.strict")


def test_when_only_dependencies_and_metadata_change(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "httpx>=0.27", "httpx>=0.28")
    given.the_agent_will_replace(scenario, "ruff>=0.6", "ruff>=0.7")
    given.the_agent_will_replace(scenario, 'name = "child"', 'name = "kid"')
    given.the_agent_will_replace(scenario, "default-groups", "constraint-dependencies")
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_later_commit_restores_the_setting(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "strict = true", "strict = false")
    given.the_agent_will_replace(scenario, "strict = false", "strict = true")
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_the_repo_has_no_pyproject(scenario: Scenario) -> None:
    given.a_repo_without_a_pyproject(scenario)
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_replacement_ref_hides_a_brake_setting_change(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "strict = true", "strict = false")
    given.a_replacement_ref_hides_the_last_commit(scenario)
    when.the_check_runs(scenario)
    then.it_refused_naming(scenario, "tool.mypy.strict")


def test_when_a_graft_hides_a_brake_setting_change(scenario: Scenario) -> None:
    given.a_repo_with_every_brake_setting(scenario)
    given.the_agent_will_replace(scenario, "strict = true", "strict = false")
    given.a_graft_hides_the_last_commit(scenario)
    when.the_check_runs(scenario, base="HEAD~1")
    then.it_refused_naming(scenario, "tool.mypy.strict")


def test_when_the_base_is_missing_the_check_breaks(scenario: Scenario) -> None:
    given.a_repo_without_a_pyproject(scenario)
    when.the_check_runs_from_a_missing_base(scenario)
    then.it_broke_naming(scenario, "missing")
