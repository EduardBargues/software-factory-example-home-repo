import ast
import re
from collections.abc import Iterator
from pathlib import Path

from checks.common.git_base import git
from checks.python.deep_modules import (
    INTERFACE_FILE,
    imported_names,
    is_inside,
    outermost_interface,
    package_root,
)

TESTS = "tests"
FAKES = f"{TESTS}.fakes"
COMPOSITION_ROOT = "__main__.py"
DSL_FILE = re.compile(r"(^|_)dsl\.py$")
TEST_CODE = re.compile(r"(^|/)tests/|(^|/)(test_[^/]*|conftest|([^/]*_)?dsl)\.py$")
NOT_BEHIND = (INTERFACE_FILE, "__init__.py")


def python_files() -> dict[Path, ast.Module]:
    listed = git("ls-files", "-z", "--", "*.py").stdout.split("\0")
    return {
        path: ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
        for path in map(Path, filter(None, listed))
        if path.is_file()
    }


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
        may_import = DSL_FILE.search(path.name) or is_inside(".".join(package), FAKES)
        return None if may_import else f"only a DSL may import a fake, not {shown}"
    parts = name.split(".")
    root = package_root(parts[0])
    if root is None or package[:1] == (TESTS,):
        return None
    interface = outermost_interface(root, parts)
    if interface is None or is_inside(name, interface):
        return None
    if not is_root and interface == outermost_interface(root, package):
        return None
    return f"import the deep module only through '{interface}', not {shown}"


def check_imports(path: Path, tree: ast.Module) -> Iterator[str]:
    is_root = is_composition_root(path, tree)
    for node in ast.walk(tree):
        if isinstance(node, ast.Import | ast.ImportFrom):
            for name, shown in imported_names(node, package_of(path)):
                if error := import_error(name, shown, path, is_root=is_root):
                    yield f"{path}:{node.lineno}: {error}"


def is_list_of_names(value: ast.expr) -> bool:
    return isinstance(value, ast.List | ast.Tuple) and all(
        isinstance(name, ast.Constant) for name in value.elts
    )


def is_re_export(statement: ast.stmt) -> bool:
    match statement:
        case ast.Import() | ast.ImportFrom():
            return True
        case ast.Assign(targets=[ast.Name(id="__all__")], value=value):
            return is_list_of_names(value)
    return False


def logic_in(tree: ast.Module) -> list[ast.stmt]:
    return [statement for statement in tree.body if not is_re_export(statement)]


def check_shape(interface: Path, files: dict[Path, ast.Module]) -> Iterator[str]:
    for statement in logic_in(files[interface]):
        yield (
            f"{interface}:{statement.lineno}: an interface file holds only imports and "
            "re-exports; move this to a file behind it"
        )
    folder = interface.parent
    has_code = any(
        logic_in(tree)
        for path, tree in files.items()
        if path.is_relative_to(folder)
        and path.name not in NOT_BEHIND
        and not is_composition_root(path, tree)
        and not TEST_CODE.search(path.relative_to(folder).as_posix())
    )
    if not has_code:
        yield (
            f"{interface}:1: there is no code behind this interface file; a deep module has "
            f"at least one file with its logic in {folder}/"
        )


def main() -> int:
    files = python_files()
    errors = [error for path, tree in files.items() for error in check_imports(path, tree)]
    for path in files:
        if path.name == INTERFACE_FILE and path.parts[0] != TESTS:
            errors.extend(check_shape(path, files))
    for error in errors:
        print(error)
    return 1 if errors else 0
