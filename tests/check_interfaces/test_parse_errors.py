import pytest

from tests.check_interfaces.dsl import given, then, when
from tests.workdir import Scenario


def test_python_that_does_not_parse_is_named_in_the_syntax_error(scenario: Scenario) -> None:
    given.a_repo(scenario, files={"pkg/orders/rules.py": "def broken(:\n"})
    with pytest.raises(SyntaxError) as failed:
        when.the_check_runs(scenario)
    assert failed.value.filename == "pkg/orders/rules.py"


def test_python_opening_with_a_byte_order_mark_is_read_as_python_reads_it(
    scenario: Scenario,
) -> None:
    given.a_repo(scenario, files={"pkg/orders/rules.py": "\ufeffdef run() -> None: ...\n"})
    when.the_check_runs(scenario)
    then.it_passed(scenario)
