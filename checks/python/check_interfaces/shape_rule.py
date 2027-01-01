import ast
from collections.abc import Iterator
from pathlib import Path

from checks.python.check_interfaces.import_rule import TEST_CODE, is_composition_root
from checks.python.deep_modules import INTERFACE_FILE

DECISIONS = (
    ast.If,
    ast.IfExp,
    ast.For,
    ast.AsyncFor,
    ast.While,
    ast.Try,
    ast.TryStar,
    ast.Match,
    ast.ListComp,
    ast.SetComp,
    ast.DictComp,
    ast.GeneratorExp,
    ast.BoolOp,
)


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
        and path.name != INTERFACE_FILE
        and not is_composition_root(path, tree)
        and not TEST_CODE.search(path.relative_to(folder).as_posix())
    )
    if not has_code:
        yield (
            f"{interface}:1: there is no code behind this interface file; a deep module has "
            f"at least one file with its logic in {folder}/"
        )


def is_plain_main_guard(statement: ast.stmt) -> bool:
    match statement:
        case ast.If(test=test, orelse=[]):
            return ast.unparse(test) == "__name__ == '__main__'"
    return False


def check_composition_root(path: Path, tree: ast.Module) -> Iterator[str]:
    guards = set(filter(is_plain_main_guard, tree.body))
    lines = {
        node.lineno for node in ast.walk(tree) if isinstance(node, DECISIONS) and node not in guards
    }
    for line in sorted(lines):
        yield (
            f"{path}:{line}: a composition root only wires dependencies; "
            "move this decision behind an interface file"
        )
