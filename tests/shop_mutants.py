import json
import sys
from pathlib import Path

from tests.workdir import Scenario

PYPROJECT = """
[tool.hatch.build.targets.wheel]
packages = ["src/shop"]

[tool.coverage.run]
omit = ["src/shop/cli.py"]
"""
ENGINE_SETTINGS = {"floor": 90, "composition_roots": ["cli.ts"]}
MUTANTS_PER_FUNCTION = 2
ENGINE_PACKAGES = Path(sys.prefix).parent / "sandcastle/node_modules"


def a_shop_on_a_branch(scenario: Scenario, *, listable: bool = True) -> None:
    scenario.write(
        {
            ".gitignore": "node_modules\n",
            "pyproject.toml": PYPROJECT,
            "sandcastle/package.json": '{"type": "module"}\n',
            "sandcastle/coverage-floor.json": json.dumps(ENGINE_SETTINGS),
            "src/shop/__init__.py": "",
            "sandcastle/price.ts": "export const price = 1;\n",
        }
    )
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()
    if listable:
        Path("sandcastle/node_modules").symlink_to(ENGINE_PACKAGES)


def python_mutants(count: int) -> str:
    pairs = "".join(
        f"def price_{n}(p):\n    return p + {n}\n\n" for n in range(count // MUTANTS_PER_FUNCTION)
    )
    return pairs + ("def tax():\n    return 21\n\n" if count % MUTANTS_PER_FUNCTION else "")


def engine_mutants(count: int) -> str:
    pairs = "".join(
        f"export function price{n}(p: number): number {{\n  return p + {n};\n}}\n"
        for n in range(count // MUTANTS_PER_FUNCTION)
    )
    return pairs + ("export const taxed = true;\n" if count % MUTANTS_PER_FUNCTION else "")
