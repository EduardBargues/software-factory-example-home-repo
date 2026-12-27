import ast
from pathlib import Path

INTERFACE = "interface"
INTERFACE_FILE = f"{INTERFACE}.py"
IMPORT_ROOTS = (Path(), Path("src"))


def check_interface_imports(node: ast.Import | ast.ImportFrom, path: str) -> list[str]:
    return [
        f"{path}:{node.lineno}: {error}"
        for name, shown in imported_names(node)
        if (error := import_error(name, shown))
    ]


def imported_names(node: ast.Import | ast.ImportFrom) -> list[tuple[str, str]]:
    if isinstance(node, ast.Import):
        return [(alias.name, f"'{alias.name}'") for alias in node.names]
    if node.level or not node.module:
        return []
    return [
        (f"{node.module}.{alias.name}", f"'{alias.name}' from '{node.module}'")
        for alias in node.names
    ]


def import_error(name: str, shown: str) -> str | None:
    parts = name.split(".")
    root = package_root(parts[0])
    if root is None:
        return None
    interface = interface_on_the_way(root, parts)
    if interface is None:
        return (
            f"{shown} is outside every deep module; move it into a deep module's folder "
            f"and import that folder's {INTERFACE_FILE}"
        )
    if name == interface or name.startswith(f"{interface}."):
        return None
    return f"import the deep module only through '{interface}', not {shown}"


def package_root(package: str) -> Path | None:
    if package == "tests":
        return None
    for root in IMPORT_ROOTS:
        if any((root / package).rglob(INTERFACE_FILE)):
            return root
    return None


def interface_on_the_way(root: Path, parts: list[str]) -> str | None:
    for depth in range(1, len(parts) + 1):
        if root.joinpath(*parts[:depth], INTERFACE_FILE).is_file():
            return ".".join([*parts[:depth], INTERFACE])
    return None
