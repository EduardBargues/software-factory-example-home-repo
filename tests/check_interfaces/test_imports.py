import pytest

from tests.check_interfaces.dsl import given, then, when
from tests.workdir import Scenario


@pytest.mark.parametrize(
    ("statement", "shown"),
    [
        ("from pkg.orders.rules import run", "'run' from 'pkg.orders.rules'"),
        ("from pkg.orders import rules", "'rules' from 'pkg.orders'"),
        ("from pkg.orders import *", "'*' from 'pkg.orders'"),
        ("from pkg import orders", "'orders' from 'pkg'"),
        ("import pkg.orders.rules", "'pkg.orders.rules'"),
        ("from ..orders.rules import run", "'run' from '..orders.rules'"),
        ("from ..orders import rules", "'rules' from '..orders'"),
        ("from .. import orders", "'orders' from '..'"),
        ("def late():\n    from pkg.orders.rules import run", "'run' from 'pkg.orders.rules'"),
    ],
)
def test_when_production_code_imports_past_another_modules_interface(
    scenario: Scenario, statement: str, shown: str
) -> None:
    given.two_deep_modules(scenario)
    given.a_repo(scenario, files={"pkg/billing/charge.py": f"{statement}\n"})
    when.the_check_runs(scenario)
    line = len(statement.splitlines())
    then.it_reported_only(
        scenario,
        f"pkg/billing/charge.py:{line}: import the deep module only through "
        f"'pkg.orders.interface', not {shown}",
    )


@pytest.mark.parametrize(
    "statement",
    [
        "from pkg.orders.interface import run",
        "from pkg.orders import interface",
        "import pkg.orders.interface",
        "from ..orders.interface import run",
        "from ..orders import interface",
    ],
)
def test_when_production_code_imports_another_modules_interface(
    scenario: Scenario, statement: str
) -> None:
    given.two_deep_modules(scenario)
    given.a_repo(scenario, files={"pkg/billing/charge.py": f"{statement}\n"})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize(
    "statement",
    [
        "from pkg.billing.rules import run",
        "from .rules import run",
        "from . import rules",
        "from pkg.billing.tax.rates import RATE",
        "from .tax.rates import RATE",
    ],
)
def test_when_files_inside_a_module_import_each_other(scenario: Scenario, statement: str) -> None:
    given.two_deep_modules(scenario)
    given.a_repo(
        scenario,
        files={
            "pkg/billing/charge.py": f"{statement}\n",
            "pkg/billing/tax/rates.py": "from ..rules import run\n\nRATE = 1\n",
        },
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize("path", ["pkg/shared.py", "scripts/start.py", "pkg/orders/__main__.py"])
def test_when_code_outside_every_module_imports_past_an_interface(
    scenario: Scenario, path: str
) -> None:
    given.two_deep_modules(scenario)
    given.a_repo(scenario, files={path: "from pkg.orders.rules import run\n"})
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario,
        f"{path}:1: import the deep module only through 'pkg.orders.interface', "
        "not 'run' from 'pkg.orders.rules'",
    )


def test_when_a_module_imports_code_that_belongs_to_no_module(scenario: Scenario) -> None:
    given.two_deep_modules(scenario)
    given.a_repo(
        scenario,
        files={
            "pkg/shared.py": "import json\n",
            "pkg/billing/charge.py": "import json\nfrom pkg.shared import load\n",
        },
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_the_package_sits_in_src(scenario: Scenario) -> None:
    given.two_deep_modules(scenario, package="src/pkg")
    given.a_repo(
        scenario,
        files={
            "src/pkg/billing/charge.py": "from .rules import run\nfrom ..orders import rules\n",
            "src/pkg/billing/tax.py": "from pkg.billing.rules import run\n",
        },
    )
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario,
        "src/pkg/billing/charge.py:2: import the deep module only through "
        "'pkg.orders.interface', not 'rules' from '..orders'",
    )


def test_when_a_package_has_no_interface_file(scenario: Scenario) -> None:
    given.a_repo(
        scenario,
        files={
            "pkg/orders/rules.py": "def run() -> None: ...\n",
            "pkg/billing/charge.py": "from pkg.orders.rules import run\n",
        },
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize(
    ("path", "statement"),
    [
        ("tests/orders/dsl.py", "from tests.fakes.github import FakeGithub"),
        ("tests/orders/filing_dsl.py", "from ..fakes import github"),
        ("tests/fakes/github.py", "from tests.fakes.answers import ANSWERS"),
        ("tests/orders/test_filing.py", "from tests.fakes.github import FakeGithub"),
        ("tests/conftest.py", "from tests.fakes.github import FakeGithub"),
    ],
)
def test_when_test_code_imports_a_fake(scenario: Scenario, path: str, statement: str) -> None:
    given.a_repo(scenario, files={path: f"{statement}\n"})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize("path", ["pkg/orders.py", "scripts/post.py"])
def test_when_production_code_imports_a_fake(scenario: Scenario, path: str) -> None:
    given.a_repo(scenario, files={path: "from tests.fakes.github import FakeGithub\n"})
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario,
        f"{path}:1: only tests may import a fake, not 'FakeGithub' from 'tests.fakes.github'",
    )


def test_when_a_test_file_imports_past_an_interface_it_is_left_to_the_test_check(
    scenario: Scenario,
) -> None:
    given.two_deep_modules(scenario)
    given.a_repo(scenario, files={"tests/orders/dsl.py": "from pkg.orders.rules import run\n"})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_script_in_a_modules_folder_imports_past_its_interface(scenario: Scenario) -> None:
    given.two_deep_modules(scenario)
    script = 'from pkg.orders.rules import run\n\nif __name__ == "__main__":\n    run()\n'
    given.a_repo(scenario, files={"pkg/orders/cli.py": script})
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario,
        "pkg/orders/cli.py:1: import the deep module only through 'pkg.orders.interface', "
        "not 'run' from 'pkg.orders.rules'",
    )


def test_when_a_main_file_imports_past_its_own_interface_with_a_relative_import(
    scenario: Scenario,
) -> None:
    given.two_deep_modules(scenario)
    given.a_repo(scenario, files={"pkg/orders/__main__.py": "from .rules import run\n"})
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario,
        "pkg/orders/__main__.py:1: import the deep module only through 'pkg.orders.interface', "
        "not 'run' from '.rules'",
    )


def test_when_the_repo_holds_files_that_are_not_python(scenario: Scenario) -> None:
    given.two_deep_modules(scenario)
    given.a_repo(scenario, files={"README.md": "from pkg.orders.rules import run, then:\n"})
    when.the_check_runs(scenario)
    then.it_passed(scenario)
