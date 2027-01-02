import locale

import pytest

from checks.python.check_test_conventions.interface import main
from tests.check_test_conventions.dsl import given, then, when
from tests.workdir import Outcome, Workdir

GOOD = "def test_when_ok():\n    given.x()\n    when.y()\n    then.z()\n"

PACKAGE = {
    "src/pkg/__init__.py": "",
    "src/pkg/config.py": "",
    "src/pkg/orders/__init__.py": "",
    "src/pkg/orders/interface.py": "",
    "src/pkg/orders/pricing.py": "",
    "src/pkg/orders/parts/interface.py": "",
}

IMPORTS_WITHOUT_PRIVATE_NAMES = (
    "from pkg import __version__\nfrom tests.dsl import _scenario\nfrom .dsl import _helper\n"
)


def test_when_a_test_imports_underscored_names_that_are_not_private(workdir: Workdir) -> None:
    given.files(
        workdir,
        {"tests/test_a.py": IMPORTS_WITHOUT_PRIVATE_NAMES + GOOD},
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_passed(workdir)


def test_plain_test_passes(workdir: Workdir) -> None:
    source = """\
from unittest.mock import Mock

from pkg.orders.interface import order

def test_orders_once():
    post = Mock()
    assert order(post) == 1
    post.assert_called_once()
"""
    workdir.write(PACKAGE | {"tests/test_a.py": source})

    workdir.run(main, ["tests/test_a.py"])

    assert workdir.outcome == Outcome(0, "")


def test_importing_a_private_name_fails(workdir: Workdir) -> None:
    workdir.write({"tests/test_a.py": "from pkg.mod import Public, _private\n"})

    workdir.run(main, ["tests/test_a.py"])

    assert workdir.outcome == Outcome(
        1,
        "tests/test_a.py:1: import only public names from the package, not '_private'\n",
    )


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
    given.files(workdir, PACKAGE | {"tests/test_a.py": source})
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
    given.files(workdir, PACKAGE | {"tests/test_a.py": source})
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
            "tests/test_a.py": "from pkg.orders.pricing import total\n",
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
            "tests/test_a.py": "from pkg.python.orders.pricing import total\n",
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
            "tests/test_a.py": "from pkg.interface import order\n",
            "tests/test_b.py": "from pkg.pricing import total\n",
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
    given.files(workdir, PACKAGE | {"tests/test_a.py": source})
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_passed(workdir)


def test_when_test_code_shares_a_name_with_a_module(workdir: Workdir) -> None:
    given.files(
        workdir,
        PACKAGE
        | {
            "tests/interface.py": "",
            "tests/test_a.py": "from tests.dsl import given\nfrom .pkg.dsl import when\n",
        },
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_passed(workdir)


def test_when_the_package_has_no_interface_file(workdir: Workdir) -> None:
    given.files(
        workdir,
        {
            "src/pkg/adapters/http.py": "",
            "tests/test_a.py": "from pkg.adapters import http\n",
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
            "tests/test_a.py": "from pkg.adapters import http\n",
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
            "tests/test_a.py": "from pkg.orders.pricing import total\n",
        },
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_failed(workdir, saying=["only through 'pkg.orders.interface'"])


def test_a_name_with_two_leading_underscores_only_is_private(workdir: Workdir) -> None:
    given.files(workdir, {"tests/test_a.py": "from pkg.mod import __hidden\n"})
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_failed(workdir, saying=["not '__hidden'"])


def test_a_file_named_interface_beside_the_package_is_not_its_interface(
    workdir: Workdir,
) -> None:
    given.files(
        workdir,
        PACKAGE
        | {"src/interface.py": "", "tests/test_a.py": "from pkg.orders.pricing import total\n"},
    )
    when.the_check_runs(workdir, "tests/test_a.py")
    then.it_failed(workdir, saying=["only through 'pkg.orders.interface'"])


def test_the_errors_go_to_the_error_stream(
    workdir: Workdir, capsys: pytest.CaptureFixture[str]
) -> None:
    given.files(workdir, {"tests/test_a.py": "from pkg.mod import _private\n"})
    assert main(["tests/test_a.py"]) == 1
    printed = capsys.readouterr()
    assert printed.out == ""
    assert printed.err == (
        "tests/test_a.py:1: import only public names from the package, not '_private'\n"
    )


def test_when_main_gets_no_argv_it_checks_the_files_on_its_command_line(
    workdir: Workdir, capsys: pytest.CaptureFixture[str]
) -> None:
    given.files(
        workdir,
        {
            "tests/test_a.py": "from pkg.mod import _a\n",
            "tests/test_b.py": "from pkg.mod import _b\n",
            "tests/test_c.py": "from pkg.mod import _c\n",
        },
    )
    workdir.monkeypatch.setattr(
        "sys.argv", ["check-test-conventions", "tests/test_a.py", "tests/test_b.py"]
    )
    assert main() == 1
    assert capsys.readouterr().err == (
        "tests/test_a.py:1: import only public names from the package, not '_a'\n"
        "tests/test_b.py:1: import only public names from the package, not '_b'\n"
    )


def test_a_test_that_does_not_parse_is_named_in_the_syntax_error(workdir: Workdir) -> None:
    given.files(workdir, {"tests/test_a.py": "def broken(:\n"})
    with pytest.raises(SyntaxError) as failed:
        main(["tests/test_a.py"])
    assert failed.value.filename == "tests/test_a.py"


def test_a_test_is_read_as_utf8_whatever_the_locale(workdir: Workdir) -> None:
    given.files(workdir, {"tests/test_a.py": "NAME = 'é'\n"})
    before = locale.setlocale(locale.LC_CTYPE)
    locale.setlocale(locale.LC_CTYPE, "C")
    try:
        when.the_check_runs(workdir, "tests/test_a.py")
    finally:
        locale.setlocale(locale.LC_CTYPE, before)
    then.it_passed(workdir)
