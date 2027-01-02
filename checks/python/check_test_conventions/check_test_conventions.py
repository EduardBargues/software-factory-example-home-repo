import ast
import sys

from checks.python.check_test_conventions.interface_imports import check_interface_imports


def is_private(name: str) -> bool:
    return name.startswith("_") and not (name.startswith("__") and name.endswith("__"))


def check_import(node: ast.ImportFrom, path: str) -> list[str]:
    module = node.module or ""  # pragma: no mutate
    if node.level or module.split(".")[0] == "tests":
        return []
    return [
        f"{path}:{node.lineno}: import only public names from the package, not '{alias.name}'"
        for alias in node.names
        if is_private(alias.name)
    ]


def check_file(path: str) -> list[str]:
    with open(path, encoding="utf-8") as source:  # pragma: no mutate
        tree = ast.parse(source.read(), filename=path)
    errors: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import | ast.ImportFrom):
            errors.extend(check_interface_imports(node, path))
        if isinstance(node, ast.ImportFrom):
            errors.extend(check_import(node, path))
    return errors


def main(argv: list[str] | None = None) -> int:
    paths = sys.argv[1:] if argv is None else argv
    errors = [error for path in paths for error in check_file(path)]
    for error in errors:
        print(error, file=sys.stderr)
    return 1 if errors else 0
