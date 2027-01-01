import json
import posixpath

from checks.typescript.check_engine_interfaces.import_rule import check_imports
from checks.typescript.check_engine_interfaces.shape_rule import check_shape
from checks.typescript.engine_code import code_tokens, unreadable_lines
from checks.typescript.engine_files import COVERAGE_FLOOR, ENGINE, INTERFACE_FILE, engine_files


def main() -> int:
    files = {
        name: code_tokens((ENGINE / name).read_text(encoding="utf-8"))
        for name in engine_files()
        if name.endswith(".ts")
    }
    composition_roots = json.loads(COVERAGE_FLOOR.read_text(encoding="utf-8"))["composition_roots"]
    errors: list[str] = []
    for name, code in files.items():
        errors.extend(unreadable_lines(f"{ENGINE}/{name}", code))
        errors.extend(check_imports(name, files))
        if posixpath.basename(name) == INTERFACE_FILE:
            errors.extend(check_shape(name, files, composition_roots))
    for error in errors:
        print(error)
    return 1 if errors else 0
