import ast
import re
from collections.abc import Iterator
from pathlib import Path

from checks.python.deep_modules import (
    TESTS,
    imported_names,
    is_inside,
    outermost_interface,
    package_root,
    past_interface,
)

FAKES = f"{TESTS}.fakes"
COMPOSITION_ROOT = "__main__.py"
TEST_CODE = re.compile(r"(^|/)tests/|(^|/)(test_[^/]*|conftest|([^/]*_)?dsl)\.py$")


def package_of(path: Path) -> tuple[str, ...]:
    folders = path.parent.parts
    return folders[1:] if folders[:1] == ("src",) else folders


def is_main_guard(statement: ast.stmt) -> bool:
    match statement:
        case ast.If(test=ast.Compare(left=ast.Name(id="__name__"))):
            return True
    return False


def is_composition_root(path: Path, tree: ast.Module) -> bool:
    return path.name == COMPOSITION_ROOT or any(map(is_main_guard, tree.body))


def import_error(name: str, shown: str, path: Path, *, is_root: bool) -> str | None:
    package = package_of(path)
    if is_inside(name, FAKES):
        is_test = TEST_CODE.search(path.as_posix())
        return None if is_test else f"only tests may import a fake, not {shown}"
    parts = name.split(".")
    root = package_root(parts[0])
    if root is None or package[:1] == (TESTS,):
        return None
    interface = outermost_interface(root, parts)
    if interface is None or is_inside(name, interface):
        return None
    if not is_root and interface == outermost_interface(root, package):
        return None
    return past_interface(interface, shown)


def check_imports(path: Path, tree: ast.Module) -> Iterator[str]:
    is_root = is_composition_root(path, tree)
    for node in ast.walk(tree):
        if isinstance(node, ast.Import | ast.ImportFrom):
            for name, shown in imported_names(node, package_of(path)):
                if error := import_error(name, shown, path, is_root=is_root):
                    yield f"{path}:{node.lineno}: {error}"
