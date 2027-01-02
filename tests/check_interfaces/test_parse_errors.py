import pytest

from tests.check_interfaces.dsl import given, when
from tests.workdir import Scenario


def test_python_that_does_not_parse_is_named_in_the_syntax_error(scenario: Scenario) -> None:
    given.a_repo(scenario, files={"pkg/orders/rules.py": "def broken(:\n"})
    with pytest.raises(SyntaxError) as failed:
        when.the_check_runs(scenario)
    assert failed.value.filename == "pkg/orders/rules.py"
