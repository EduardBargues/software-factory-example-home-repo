import sys
from importlib.machinery import ModuleSpec
from types import ModuleType

import pytest

from tests.mutation_run.dsl import given, when
from tests.workdir import Scenario


def a_mutmut_with_no_origin() -> ModuleType:
    module = ModuleType("mutmut")
    module.__spec__ = ModuleSpec("mutmut", None)
    return module


@pytest.mark.parametrize("found", [None, a_mutmut_with_no_origin()])
def test_a_missing_mutmut_is_named(scenario: Scenario, found: ModuleType | None) -> None:
    given.a_shop(scenario, test="total(100)")
    scenario.monkeypatch.setitem(sys.modules, "mutmut", found)

    with pytest.raises(ModuleNotFoundError) as error:
        when.the_whole_repo_is_graded(scenario)

    assert error.value.args == ("mutmut",)
