import json
from pathlib import Path

from checks.python.grade_tests.interface import main
from tests.workdir import Scenario

PRICE = Path("src/shop/price.py")
TOTAL = "def total(price: int) -> int:\n    return price + 5\n"
TAXED = TOTAL.replace("5", "21")
REFUND = "def refund(price: int) -> int:\n    return price - 21\n"
SETTINGS = """
[tool.hatch.build.targets.wheel]
packages = ["src/shop"]

[tool.pytest.ini_options]
addopts = "--cov=shop"

[tool.coverage.report]
fail_under = 90
"""


def shop_with(scenario: Scenario, test: str, settings: str = SETTINGS, price: str = TOTAL) -> None:
    scenario.write(
        {
            ".gitignore": ".coverage\n.pytest_cache/\n__pycache__/\n",
            "pyproject.toml": settings,
            "src/shop/__init__.py": "",
            str(PRICE): price,
            "tests/__init__.py": "",
            "tests/test_price.py": (
                f"from shop.price import total\n\n\ndef test_price() -> None:\n    {test}\n"
            ),
        }
    )
    scenario.monkeypatch.setenv("PYTHONPATH", "src")
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()


def priced_functions(count: int) -> str:
    return "".join(f"def price_{n}(p: int) -> int:\n    return p + {n}\n\n" for n in range(count))


def change(scenario: Scenario, files: dict[str, str]) -> str:
    scenario.write(files)
    scenario.commit()
    return scenario.git("rev-parse", "HEAD").strip()


def graded(scenario: Scenario, *args: str) -> dict[str, object]:
    assert main(list(args)) == 0
    grading = json.loads(scenario.capsys.readouterr().out)
    assert isinstance(grading, dict)
    return grading
