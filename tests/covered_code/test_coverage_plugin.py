from tests.covered_code.dsl import (
    PRICE,
    PYPROJECT,
    PYTHON_TEST,
    a_shop_on_a_branch,
    change,
    covered,
)
from tests.workdir import Scenario

PLUGIN = "def coverage_init(reg: object, options: object) -> None:\n    pass\n"


def test_a_coverage_plugin_of_the_repo_is_found(scenario: Scenario) -> None:
    a_shop_on_a_branch(
        scenario,
        "assert total(1) == 6",
        {
            "pyproject.toml": f'{PYPROJECT}\n[tool.coverage.run]\nplugins = ["shop.plugin"]\n',
            "src/shop/plugin.py": PLUGIN,
        },
    )
    change(scenario, {str(PYTHON_TEST): PYTHON_TEST.read_text() + "\n"})

    assert covered(scenario) == [str(PRICE)]
