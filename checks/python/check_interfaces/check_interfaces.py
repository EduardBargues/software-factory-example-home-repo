import ast
from pathlib import Path

from checks.common.git_base import git
from checks.python.check_interfaces.import_rule import COMPOSITION_ROOT, check_imports
from checks.python.check_interfaces.shape_rule import check_composition_root, check_shape
from checks.python.deep_modules import INTERFACE_FILE, TESTS


def parsed(path: Path) -> ast.Module:
    source = path.read_text(encoding="utf-8")  # pragma: no mutate
    return ast.parse(source, filename=str(path))


def python_files() -> dict[Path, ast.Module]:
    listed = git("ls-files", "-z", "*.py").stdout.split("\0")
    return {path: parsed(path) for path in map(Path, filter(None, listed)) if path.is_file()}


def main() -> int:
    files = python_files()
    errors = [error for path, tree in files.items() for error in check_imports(path, tree)]
    for path, tree in files.items():
        if path.name == COMPOSITION_ROOT:
            errors.extend(check_composition_root(path, tree))
        if path.name == INTERFACE_FILE and path.parts[0] != TESTS:
            errors.extend(check_shape(path, files))
    for error in errors:
        print(error)
    return 1 if errors else 0
