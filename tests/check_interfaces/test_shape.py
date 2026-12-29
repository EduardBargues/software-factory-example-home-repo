import pytest

from tests.check_interfaces.dsl import given, then, when
from tests.workdir import Scenario

RULES = "def run() -> None: ...\n"
LOGIC = "an interface file holds only imports and re-exports; move this to a file behind it"


def test_when_an_interface_file_holds_only_imports_and_re_exports(scenario: Scenario) -> None:
    given.a_repo(
        scenario,
        files={
            "pkg/orders/interface.py": (
                "import json\n"
                "from pkg.orders.rules import (\n    Order,\n    run as run,\n)\n\n"
                '__all__ = ["Order", "json", "run"]\n'
            ),
            "pkg/orders/rules.py": RULES,
        },
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize(
    "statement",
    [
        "def helper() -> None: ...",
        "class Order: ...",
        "LIMIT = 3",
        "type Name = str",
        "__all__ = names()",
        "__all__ = [name for name in ()]",
        '__all__ = LIMIT = ["run"]',
        "if True:\n    from pkg.orders.rules import other",
        "run()",
        '"""Orders."""',
    ],
)
def test_when_an_interface_file_holds_anything_else(scenario: Scenario, statement: str) -> None:
    given.a_repo(
        scenario,
        files={
            "pkg/orders/interface.py": f"from pkg.orders.rules import run\n\n{statement}\n",
            "pkg/orders/rules.py": RULES,
        },
    )
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, f"pkg/orders/interface.py:3: {LOGIC}")


def test_when_an_interface_file_holds_several_other_statements(scenario: Scenario) -> None:
    given.a_repo(
        scenario,
        files={
            "pkg/orders/interface.py": "A = 1\nfrom pkg.orders.rules import run\nB = 2\n",
            "pkg/orders/rules.py": RULES,
        },
    )
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario, f"pkg/orders/interface.py:1: {LOGIC}", f"pkg/orders/interface.py:3: {LOGIC}"
    )


@pytest.mark.parametrize(
    "files",
    [
        {},
        {"__init__.py": "from pkg.orders.interface import run\n"},
        {"__main__.py": "from pkg.orders.interface import run\n\nrun()\n"},
        {"rules.py": ""},
        {"rules.py": "from pkg.shared import run\n"},
        {"dsl.py": RULES, "tests/helpers.py": RULES, "test_orders.py": RULES},
    ],
)
def test_when_a_module_has_no_code_behind_its_interface(
    scenario: Scenario, files: dict[str, str]
) -> None:
    given.a_repo(
        scenario,
        files={
            "pkg/shared.py": RULES,
            "pkg/orders/interface.py": "from pkg.shared import run\n",
            **{f"pkg/orders/{name}": text for name, text in files.items()},
        },
    )
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario,
        "pkg/orders/interface.py:1: there is no code behind this interface file; "
        "a deep module has at least one file with its logic in pkg/orders/",
    )


def test_when_the_code_behind_an_interface_sits_in_a_subfolder(scenario: Scenario) -> None:
    given.a_repo(
        scenario,
        files={
            "pkg/orders/interface.py": "from pkg.orders.steps.file import run\n",
            "pkg/orders/steps/file.py": RULES,
        },
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_the_code_behind_an_interface_sits_in_the_package_file(scenario: Scenario) -> None:
    given.a_repo(
        scenario,
        files={
            "pkg/orders/interface.py": "from pkg.orders import run\n",
            "pkg/orders/__init__.py": RULES,
        },
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_file_among_the_tests_is_named_like_an_interface(scenario: Scenario) -> None:
    given.a_repo(scenario, files={"tests/orders/interface.py": RULES})
    when.the_check_runs(scenario)
    then.it_passed(scenario)
