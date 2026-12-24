import ast
import sys
import tomllib
from pathlib import Path

TEST_DEFS = (ast.FunctionDef, ast.AsyncFunctionDef)
DSL = ("given", "when", "then")
NAME_PREFIX = "test_when_"


def check_test(fn: ast.FunctionDef | ast.AsyncFunctionDef, path: str) -> list[str]:
    errors: list[str] = []
    if not (fn.name.startswith(NAME_PREFIX) and len(fn.name) > len(NAME_PREFIX)):
        errors.append(f"{path}:{fn.lineno}: '{fn.name}' must be named test_when_<scenario>")
    used: set[str] = set()
    for node in ast.walk(fn):
        if isinstance(node, ast.Assert):
            errors.append(f"{path}:{node.lineno}: assert through the `then` DSL, not a bare assert")
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
            if node.func.attr.startswith("assert_"):
                errors.append(
                    f"{path}:{node.lineno}: assert through `then`, not a mock .{node.func.attr}()"
                )
            target = node.func.value
            if isinstance(target, ast.Name) and target.id in DSL:
                used.add(target.id)
    errors.extend(
        f"{path}:{fn.lineno}: '{fn.name}' must use `{dsl}.` (given / when / then)"
        for dsl in DSL
        if dsl not in used
    )
    return errors


def is_private(name: str) -> bool:
    return name.startswith("_") and not (name.startswith("__") and name.endswith("__"))


def check_import(node: ast.ImportFrom, path: str) -> list[str]:
    module = node.module or ""
    if node.level or module.split(".")[0] == "tests":
        return []
    return [
        f"{path}:{node.lineno}: import only public names from the package, not '{alias.name}'"
        for alias in node.names
        if is_private(alias.name)
    ]


class InvalidSeamsError(Exception):
    pass


def read_seams() -> list[str]:
    config = Path("pyproject.toml")
    if not config.is_file():
        return []
    project = tomllib.loads(config.read_text(encoding="utf-8"))
    seams: object = project.get("tool", {}).get("check-test-conventions", {}).get("seams", [])
    if not isinstance(seams, list):
        raise InvalidSeamsError
    names = [seam for seam in seams if isinstance(seam, str)]
    if len(names) != len(seams):
        raise InvalidSeamsError
    return names


def is_under_seam(name: str, seams: list[str]) -> bool:
    return any(name == seam or name.startswith(f"{seam}.") for seam in seams)


def imported_names(node: ast.Import | ast.ImportFrom) -> list[tuple[str, str]]:
    if isinstance(node, ast.Import):
        return [(alias.name, f"'{alias.name}'") for alias in node.names]
    if node.level or not node.module:
        return []
    return [
        (f"{node.module}.{alias.name}", f"'{alias.name}' from '{node.module}'")
        for alias in node.names
    ]


def check_seams(node: ast.Import | ast.ImportFrom, path: str, seams: list[str]) -> list[str]:
    packages = {seam.split(".")[0] for seam in seams}
    return [
        f"{path}:{node.lineno}: import the package only through its declared seams "
        f"({', '.join(seams)}), not {shown}"
        for name, shown in imported_names(node)
        if name.split(".")[0] in packages and not is_under_seam(name, seams)
    ]


def check_file(path: str, seams: list[str]) -> list[str]:
    with open(path, encoding="utf-8") as source:
        tree = ast.parse(source.read(), filename=path)
    errors: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import | ast.ImportFrom):
            errors.extend(check_seams(node, path, seams))
        if isinstance(node, ast.ImportFrom):
            errors.extend(check_import(node, path))
        elif isinstance(node, TEST_DEFS) and node.name.startswith("test"):
            errors.extend(check_test(node, path))
    return errors


def main(argv: list[str] | None = None) -> int:
    paths = sys.argv[1:] if argv is None else argv
    try:
        seams = read_seams()
    except InvalidSeamsError:
        print("seams in pyproject.toml must be a list of module names", file=sys.stderr)
        return 1
    errors = [error for path in paths for error in check_file(path, seams)]
    for error in errors:
        print(error, file=sys.stderr)
    return 1 if errors else 0
