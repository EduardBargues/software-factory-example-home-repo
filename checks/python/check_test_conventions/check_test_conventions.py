import ast
import sys

from checks.python.check_test_conventions.interface_imports import check_interface_imports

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


def check_file(path: str) -> list[str]:
    with open(path, encoding="utf-8") as source:
        tree = ast.parse(source.read(), filename=path)
    errors: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import | ast.ImportFrom):
            errors.extend(check_interface_imports(node, path))
        if isinstance(node, ast.ImportFrom):
            errors.extend(check_import(node, path))
        elif isinstance(node, TEST_DEFS) and node.name.startswith("test"):
            errors.extend(check_test(node, path))
    return errors


def main(argv: list[str] | None = None) -> int:
    paths = sys.argv[1:] if argv is None else argv
    errors = [error for path in paths for error in check_file(path)]
    for error in errors:
        print(error, file=sys.stderr)
    return 1 if errors else 0
