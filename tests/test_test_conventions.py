import pytest

from tests.shared_checks_dsl import Workdir, given, then, when

CHECK = "check-test-conventions"
GOOD = "def test_when_ok():\n    given.x()\n    when.y()\n    then.z()\n"


PERMITTED_IMPORTS = (
    "from pkg import __version__\n"
    "from tests.dsl import _scenario\n"
    "from .dsl import _helper\n"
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
