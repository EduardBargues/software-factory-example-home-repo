import ast
from collections.abc import Sequence
from pathlib import Path

TESTS = "tests"
INTERFACE = "interface"
INTERFACE_FILE = f"{INTERFACE}.py"
IMPORT_ROOTS = (Path(), Path("src"))


def imported_names(
    node: ast.Import | ast.ImportFrom, package: Sequence[str] = ()
) -> list[tuple[str, str]]:
    if isinstance(node, ast.Import):
        return [(alias.name, f"'{alias.name}'") for alias in node.names]
    module = node.module or ""
    source = [part for part in module.split(".") if part]  # pragma: no mutate
    if node.level:
        source = [*package[: len(package) + 1 - node.level], *source]
    shown = "." * node.level + module
    return [
        (".".join([*source, alias.name]), f"'{alias.name}' from '{shown}'") for alias in node.names
    ]


def package_root(package: str) -> Path | None:
    if package == TESTS:
        return None
    for root in IMPORT_ROOTS:
        if any((root / package).rglob(INTERFACE_FILE)):
            return root
    return None


def outermost_interface(root: Path, parts: Sequence[str]) -> str | None:
    for depth, _ in enumerate(parts, 1):
        if root.joinpath(*parts[:depth], INTERFACE_FILE).is_file():
            return ".".join([*parts[:depth], INTERFACE])
    return None


def is_inside(name: str, interface: str) -> bool:
    return name == interface or name.startswith(f"{interface}.")


def past_interface(interface: str, shown: str) -> str:
    return f"import the deep module only through '{interface}', not {shown}"
