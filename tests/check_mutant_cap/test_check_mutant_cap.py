import pytest

from checks.python.check_mutant_cap.interface import main
from tests.shop_mutants import a_shop_on_a_branch, engine_mutants, python_mutants
from tests.workdir import Outcome, Scenario

GRILL_BOT = "https://github.com/EduardBargues/software-factory-example-grill-bot.git"


def checked(
    scenario: Scenario, files: dict[str, str], origin: str | None = None, *, listable: bool = True
) -> Outcome:
    a_shop_on_a_branch(scenario, listable=listable)
    if origin:
        scenario.git("remote", "set-url", "origin", origin)
    scenario.write(files)
    scenario.run(main, list(files))
    return scenario.outcome


@pytest.mark.parametrize(
    "files",
    [
        {"sandcastle/stock.ts": engine_mutants(135), "src/shop/stock.py": python_mutants(135)},
        {"sandcastle/stock.ts": engine_mutants(134), "sandcastle/price.ts": engine_mutants(134)},
    ],
)
def test_code_files_under_the_cap_pass(scenario: Scenario, files: dict[str, str]) -> None:
    assert checked(scenario, files) == Outcome(0, "")


def test_an_engine_file_over_the_cap_fails_naming_it_its_count_and_the_cap(
    scenario: Scenario,
) -> None:
    outcome = checked(
        scenario,
        {"sandcastle/stock.ts": engine_mutants(137), "sandcastle/price.ts": engine_mutants(20)},
    )

    assert outcome == Outcome(
        1, "sandcastle/stock.ts: 137 engine mutants, cap 135: split it along a seam\n"
    )


def test_a_python_file_over_the_cap_fails_naming_it_its_count_and_the_cap(
    scenario: Scenario,
) -> None:
    outcome = checked(scenario, {"src/shop/stock.py": python_mutants(136)})

    assert outcome == Outcome(
        1, "src/shop/stock.py: 136 Python mutants, cap 135: split it along a seam\n"
    )


def test_each_file_over_the_cap_is_named(scenario: Scenario) -> None:
    outcome = checked(
        scenario,
        {"src/shop/stock.py": python_mutants(140), "src/shop/price.py": python_mutants(138)},
    )

    assert outcome == Outcome(
        1,
        "src/shop/price.py: 138 Python mutants, cap 135: split it along a seam\n"
        "src/shop/stock.py: 140 Python mutants, cap 135: split it along a seam\n",
    )


def test_each_repo_has_its_own_cap_for_each_language(scenario: Scenario) -> None:
    outcome = checked(
        scenario,
        {"src/shop/stock.py": python_mutants(5002), "sandcastle/stock.ts": engine_mutants(136)},
        origin=GRILL_BOT,
    )

    assert outcome == Outcome(
        1,
        "sandcastle/stock.ts: 136 engine mutants, cap 135: split it along a seam\n"
        "src/shop/stock.py: 5002 Python mutants, cap 5000: split it along a seam\n",
    )


def test_files_coverage_leaves_out_are_not_counted(scenario: Scenario) -> None:
    outcome = checked(
        scenario,
        {
            "src/shop/cli.py": python_mutants(300),
            "tests/test_stock.py": python_mutants(300),
            "sandcastle/cli.ts": engine_mutants(300),
            "sandcastle/tests/stock.test.ts": engine_mutants(300),
            "README.md": "shop\n",
        },
    )

    assert outcome == Outcome(0, "")


def test_mutants_that_cant_be_listed_fail_the_brake(scenario: Scenario) -> None:
    outcome = checked(scenario, {"sandcastle/stock.ts": engine_mutants(4)}, listable=False)

    assert outcome.code == 2
    assert outcome.output.startswith("The mutants could not be listed: StrykerJS failed")
    assert "ERR_MODULE_NOT_FOUND" in outcome.output
    assert not outcome.output.endswith("\n\n")


def test_python_mutants_that_cant_be_listed_fail_the_brake(scenario: Scenario) -> None:
    outcome = checked(scenario, {"src/shop/stock.py": "def price(:\n"})

    assert outcome.code == 2
    assert outcome.output.startswith("The mutants could not be listed: mutmut failed")
    assert "invalid python syntax" in outcome.output
    assert not outcome.output.endswith("\n\n")


def test_only_the_named_files_are_checked(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario)
    scenario.write(
        {
            "sandcastle/stock.ts": engine_mutants(137),
            "src/shop/stock.py": python_mutants(136),
            "src/shop/price.py": python_mutants(2),
        }
    )

    scenario.run(main, ["src/shop/price.py"])

    assert scenario.outcome == Outcome(0, "")


def test_a_named_file_that_is_gone_is_passed_over(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario)

    scenario.run(main, ["src/shop/gone.py", "sandcastle/gone.ts"])

    assert scenario.outcome == Outcome(0, "")


def test_python_files_alone_need_no_engine_packages(scenario: Scenario) -> None:
    outcome = checked(scenario, {"src/shop/stock.py": python_mutants(2)}, listable=False)

    assert outcome == Outcome(0, "")


def test_engine_files_alone_list_no_python_mutants(scenario: Scenario) -> None:
    a_shop_on_a_branch(scenario)
    scenario.write({"sandcastle/stock.ts": engine_mutants(2), "src/shop/stock.py": "def price(:\n"})

    scenario.run(main, ["sandcastle/stock.ts"])

    assert scenario.outcome == Outcome(0, "")
