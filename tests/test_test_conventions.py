import pytest

from tests.shared_checks_dsl import Workdir, given, then, when

CHECK = "check-test-conventions"
GOOD = "def test_when_ok():\n    given.x()\n    when.y()\n    then.z()\n"


PERMITTED_IMPORTS = (
    "from pkg import __version__\nfrom tests.dsl import _scenario\nfrom .dsl import _helper\n"
)


def test_when_a_test_follows_the_conventions(workdir: Workdir) -> None:
    given.files(
        workdir,
        {"tests/test_a.py": PERMITTED_IMPORTS + GOOD + "\n\ndef helper():\n    assert True\n"},
    )
    when.the_check_runs(workdir, CHECK, "tests/test_a.py")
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
    when.the_check_runs(workdir, CHECK, "tests/test_a.py")
    then.it_failed(workdir, saying=[error])


SEAMS = '[tool.check-test-conventions]\nseams = ["pkg.domain", "pkg.cli.run"]\n'


@pytest.mark.parametrize(
    ("source", "imported"),
    [
        ("from pkg.adapters.http import get\n", "'get' from 'pkg.adapters.http'"),
        ("from pkg import adapters\n", "'adapters' from 'pkg'"),
        ("from pkg import domain, adapters\n", "'adapters' from 'pkg'"),
        ("import pkg.__main__\n", "'pkg.__main__'"),
        ("import pkg\n", "'pkg'"),
        ("from pkg.domain_internals import x\n", "'x' from 'pkg.domain_internals'"),
        ("def helper():\n    import pkg.adapters\n", "'pkg.adapters'"),
    ],
)
def test_when_a_test_imports_the_package_outside_its_seams(
    workdir: Workdir, source: str, imported: str
) -> None:
    given.files(workdir, {"pyproject.toml": SEAMS, "tests/test_a.py": source + GOOD})
    when.the_check_runs(workdir, CHECK, "tests/test_a.py")
    then.it_failed(workdir, saying=[imported, "declared seams (pkg.domain, pkg.cli.run)"])


@pytest.mark.parametrize(
    "source",
    [
        "from pkg.domain import Order\n",
        "from pkg.domain.orders import Order\n",
        "from pkg import domain\n",
        "from pkg.cli import run\n",
        "import pkg.domain\n",
        "import pkg.domain.orders as orders\n",
        "import pytest\nfrom tests.dsl import given\nfrom .dsl import when\nfrom . import dsl\n",
    ],
)
def test_when_a_test_imports_the_package_through_its_seams(workdir: Workdir, source: str) -> None:
    given.files(workdir, {"pyproject.toml": SEAMS, "tests/test_a.py": source + GOOD})
    when.the_check_runs(workdir, CHECK, "tests/test_a.py")
    then.it_passed(workdir)


@pytest.mark.parametrize(
    "config",
    [
        '[project]\nname = "pkg"\n',
        "[tool.check-test-conventions]\nseams = []\n",
    ],
)
def test_when_a_repo_declares_no_seams(workdir: Workdir, config: str) -> None:
    given.files(
        workdir,
        {"pyproject.toml": config, "tests/test_a.py": "from pkg.adapters import http\n" + GOOD},
    )
    when.the_check_runs(workdir, CHECK, "tests/test_a.py")
    then.it_passed(workdir)


@pytest.mark.parametrize("seams", ['"pkg.domain"', "[1]"])
def test_when_the_seams_are_not_a_list_of_modules(workdir: Workdir, seams: str) -> None:
    given.files(
        workdir,
        {
            "pyproject.toml": f"[tool.check-test-conventions]\nseams = {seams}\n",
            "tests/test_a.py": "from pkg.adapters import http\n" + GOOD,
        },
    )
    when.the_check_runs(workdir, CHECK, "tests/test_a.py")
    then.it_failed(workdir, saying=["seams in pyproject.toml must be a list of module names"])
