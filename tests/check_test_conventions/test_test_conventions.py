import pytest

from tests.check_test_conventions.dsl import given, then, when
from tests.workdir import Workdir

GOOD = "def test_when_ok():\n    given.x()\n    when.y()\n    then.z()\n"


IMPORTS_WITHOUT_PRIVATE_NAMES = (
    "from pkg import __version__\nfrom tests.dsl import _scenario\nfrom .dsl import _helper\n"
)


def test_when_a_test_follows_the_conventions(workdir: Workdir) -> None:
    given.files(
        workdir,
        {
            "tests/test_a.py": IMPORTS_WITHOUT_PRIVATE_NAMES
            + GOOD
            + "\n\ndef helper():\n    assert True\n"
        },
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_passed(workdir)


@pytest.mark.parametrize(
    ("source", "error"),
    [
        (GOOD.replace("test_when_ok", "test_ok"), "'test_ok' must be named test_when_<scenario>"),
        (GOOD.replace("test_when_ok", "test_when_"), "must be named test_when_<scenario>"),
        (GOOD + "    assert 1\n", "tests/test_a.py:5: assert through the `then` DSL"),
        (GOOD + "    m.assert_called()\n", "not a mock .assert_called()"),
        (GOOD.replace("    when.y()\n", ""), "'test_when_ok' must use `when.`"),
        (
            "async def test_when_ok():\n    given.x()\n    then.z()\n",
            "'test_when_ok' must use `when.`",
        ),
        (
            "from pkg.mod import Public, _private\n" + GOOD,
            "tests/test_a.py:1: import only public names from the package, not '_private'",
        ),
    ],
)
def test_when_a_test_breaks_a_convention(workdir: Workdir, source: str, error: str) -> None:
    given.files(workdir, {"tests/test_a.py": source})
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_failed(workdir, saying=[error])


PACKAGE = {
    "src/pkg/__init__.py": "",
    "src/pkg/config.py": "",
    "src/pkg/orders/__init__.py": "",
    "src/pkg/orders/interface.py": "",
    "src/pkg/orders/pricing.py": "",
    "src/pkg/orders/parts/interface.py": "",
}


@pytest.mark.parametrize(
    ("source", "imported"),
    [
        ("from pkg.orders.pricing import total\n", "'total' from 'pkg.orders.pricing'"),
        ("from pkg.orders import pricing\n", "'pricing' from 'pkg.orders'"),
        ("from pkg.orders import interface, pricing\n", "'pricing' from 'pkg.orders'"),
        ("from pkg import orders\n", "'orders' from 'pkg'"),
        ("import pkg.orders\n", "'pkg.orders'"),
        ("from pkg.orders.pricing import *\n", "'*' from 'pkg.orders.pricing'"),
        ("import pkg.orders.pricing as pricing\n", "'pkg.orders.pricing'"),
        ("from pkg.orders.interface_parts import x\n", "'x' from 'pkg.orders.interface_parts'"),
        ("from pkg.orders.parts.interface import x\n", "'x' from 'pkg.orders.parts.interface'"),
        ("def helper():\n    import pkg.orders.pricing\n", "'pkg.orders.pricing'"),
    ],
)
def test_when_a_test_imports_past_a_modules_interface(
    workdir: Workdir, source: str, imported: str
) -> None:
    given.files(workdir, PACKAGE | {"tests/test_a.py": source + GOOD})
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_failed(
        workdir,
        saying=[f"import the deep module only through 'pkg.orders.interface', not {imported}"],
    )


@pytest.mark.parametrize(
    ("source", "imported"),
    [
        ("from pkg.config import load\n", "'load' from 'pkg.config'"),
        ("from pkg import config\n", "'config' from 'pkg'"),
        ("import pkg.config\n", "'pkg.config'"),
        ("import pkg\n", "'pkg'"),
        ("from pkg import __version__\n", "'__version__' from 'pkg'"),
    ],
)
def test_when_a_test_imports_code_outside_every_module(
    workdir: Workdir, source: str, imported: str
) -> None:
    given.files(workdir, PACKAGE | {"tests/test_a.py": source + GOOD})
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_failed(
        workdir,
        saying=[f"tests/test_a.py:1: {imported} is outside every deep module", "interface.py"],
    )


def test_when_the_package_sits_at_the_repo_root(workdir: Workdir) -> None:
    given.files(
        workdir,
        {
            "pkg/orders/interface.py": "",
            "pkg/orders/pricing.py": "",
            "tests/test_a.py": "from pkg.orders.pricing import total\n" + GOOD,
        },
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_failed(workdir, saying=["only through 'pkg.orders.interface'"])


def test_when_the_module_is_nested_deeper_in_the_package(workdir: Workdir) -> None:
    given.files(
        workdir,
        {
            "pkg/python/orders/interface.py": "",
            "pkg/python/orders/pricing.py": "",
            "tests/test_a.py": "from pkg.python.orders.pricing import total\n" + GOOD,
        },
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_failed(workdir, saying=["only through 'pkg.python.orders.interface'"])


def test_when_the_whole_package_is_one_module(workdir: Workdir) -> None:
    given.files(
        workdir,
        {
            "src/pkg/interface.py": "",
            "src/pkg/pricing.py": "",
            "tests/test_a.py": "from pkg.interface import order\n" + GOOD,
            "tests/test_b.py": "from pkg.pricing import total\n" + GOOD,
        },
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_passed(workdir)
    when.the_check_runs(workdir, "tests/test_b.py")
    then.it_failed(workdir, saying=["only through 'pkg.interface'"])


@pytest.mark.parametrize(
    "source",
    [
        "from pkg.orders.interface import Order\n",
        "from pkg.orders import interface\n",
        "import pkg.orders.interface\n",
        "import pkg.orders.interface as orders\n",
        "import pytest\nfrom tests.dsl import given\nfrom .dsl import when\nfrom . import dsl\n",
    ],
)
def test_when_a_test_imports_a_module_through_its_interface(workdir: Workdir, source: str) -> None:
    given.files(workdir, PACKAGE | {"tests/test_a.py": source + GOOD})
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_passed(workdir)


def test_when_test_code_shares_a_name_with_a_module(workdir: Workdir) -> None:
    given.files(
        workdir,
        PACKAGE
        | {
            "tests/interface.py": "",
            "tests/test_a.py": "from tests.dsl import given\nfrom .pkg.dsl import when\n" + GOOD,
        },
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_passed(workdir)


def test_when_the_package_has_no_interface_file(workdir: Workdir) -> None:
    given.files(
        workdir,
        {
            "src/pkg/adapters/http.py": "",
            "tests/test_a.py": "from pkg.adapters import http\n" + GOOD,
        },
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_passed(workdir)


def test_when_a_repo_still_declares_seams(workdir: Workdir) -> None:
    given.files(
        workdir,
        {
            "pyproject.toml": '[tool.check-test-conventions]\nseams = ["pkg.domain"]\n',
            "src/pkg/adapters/http.py": "",
            "tests/test_a.py": "from pkg.adapters import http\n" + GOOD,
        },
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_passed(workdir)


def test_when_declared_seams_name_a_file_behind_an_interface(workdir: Workdir) -> None:
    given.files(
        workdir,
        PACKAGE
        | {
            "pyproject.toml": '[tool.check-test-conventions]\nseams = ["pkg.orders.pricing"]\n',
            "tests/test_a.py": "from pkg.orders.pricing import total\n" + GOOD,
        },
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_failed(workdir, saying=["only through 'pkg.orders.interface'"])
