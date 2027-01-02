import json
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
ENGINE_CHECKED = "assert.equal(total(100), 105)"


def engine_test(imports: str, body: str) -> str:
    return (
        'import assert from "node:assert/strict";\nimport { test } from "node:test";\n'
        f"{imports}\n\n"
        f'test("price", async () => {{\n  {body};\n}});\n'
    )


def an_engine_on_a_branch(
    scenario: Scenario, test: str, files: dict[str, str] | None = None
) -> None:
    scenario.write(
        {
            ".gitignore": "node_modules\n",
            "pyproject.toml": PYPROJECT,
            "sandcastle/package.json": '{"type": "module"}\n',
            "sandcastle/coverage-floor.json": '{"floor": 90, "composition_roots": []}\n',
            str(ENGINE_PRICE): (
                "const fee = (): number => 5;\nconst FEE = fee();\n"
                "export const total = (price: number): number => price + FEE;\n"
            ),
            str(ENGINE_TEST): engine_test('import { total } from "./price.ts";', test),
            **(files or {}),
        }
    )
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()
