import ast

from checks.python.deep_modules import (
    INTERFACE_FILE,
    imported_names,
    is_inside,
    outermost_interface,
    package_root,
)


def check_interface_imports(node: ast.Import | ast.ImportFrom, path: str) -> list[str]:
    if isinstance(node, ast.ImportFrom) and node.level:
        return []
    return [
        f"{path}:{node.lineno}: {error}"
        for name, shown in imported_names(node)
        if (error := import_error(name, shown))
    ]


def import_error(name: str, shown: str) -> str | None:
    parts = name.split(".")
    root = package_root(parts[0])
    if root is None:
        return None
    interface = outermost_interface(root, parts)
    if interface is None:
        return (
            f"{shown} is outside every deep module; move it into a deep module's folder "
            f"and import that folder's {INTERFACE_FILE}"
        )
    if is_inside(name, interface):
        return None
    return f"import the deep module only through '{interface}', not {shown}"
