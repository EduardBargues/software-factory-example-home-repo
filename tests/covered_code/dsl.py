import json
import sys
from pathlib import Path

from checks.python.covered_code.interface import covered_code
from tests.workdir import Scenario

PRICE = Path("src/shop/price.py")
STOCK = Path("src/shop/stock.py")
PYTHON_TEST = Path("tests/shop/test_price.py")
PYPROJECT = """
[tool.hatch.build.targets.wheel]
packages = ["src/shop"]
"""
TOTAL = "def total(price: int) -> int:\n    return price + 5\n"
REFUND = "def refund(price: int) -> int:\n    return price - 21\n"


def working_tree() -> dict[str, str]:
    return {
        str(path): path.read_text(encoding="utf-8")
        for path in sorted(Path().rglob("*"))
        if path.is_file() and path.parts[0] != ".git"
    }


def a_shop_on_a_branch(scenario: Scenario, test: str, files: dict[str, str] | None = None) -> None:
    scenario.write(
        {
            ".gitignore": ".coverage\n.pytest_cache/\n__pycache__/\n",
            "pyproject.toml": PYPROJECT,
            "src/shop/__init__.py": "",
            str(PRICE): TOTAL,
            str(STOCK): REFUND,
            str(PYTHON_TEST): (
                "import shop.stock\nfrom shop.price import total\n\n\n"
                f"def test_price() -> None:\n    {test}\n"
            ),
            **(files or {}),
        }
    )
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()


def change(scenario: Scenario, files: dict[str, str]) -> None:
    scenario.write(files)
    scenario.commit()


def covered(scenario: Scenario, base: str = "origin/main") -> list[str]:
    before = json.dumps(working_tree())
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)
    found = covered_code(repo, base)
    scenario.monkeypatch.chdir(repo)
    assert json.dumps(working_tree()) == before
    return found


ENGINE_PRICE = Path("sandcastle/price.ts")
ENGINE_TEST = Path("sandcastle/price.test.ts")
ENGINE_PACKAGES = Path(sys.prefix).parent / "sandcastle/node_modules"


def an_engine_on_a_branch(
    scenario: Scenario, test: str, files: dict[str, str] | None = None
) -> None:
    scenario.write(
        {
            ".gitignore": "node_modules\n",
            "pyproject.toml": PYPROJECT,
            "sandcastle/package.json": '{"type": "module"}\n',
            "sandcastle/coverage-floor.json": '{"floor": 90, "composition_roots": []}\n',
            str(ENGINE_PRICE): "export const total = (price: number): number => price + 5;\n",
            str(ENGINE_TEST): (
                'import assert from "node:assert/strict";\n'
                'import { test } from "node:test";\n'
                'import { total } from "./price.ts";\n\n'
                f'test("price", () => {{\n  {test};\n}});\n'
            ),
            **(files or {}),
        }
    )
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()
    Path("sandcastle/node_modules").symlink_to(ENGINE_PACKAGES)
