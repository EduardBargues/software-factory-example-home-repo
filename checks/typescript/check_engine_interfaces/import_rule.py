from collections.abc import Iterator

from checks.typescript.engine_code import Token, imported_file, imports
from checks.typescript.engine_files import ENGINE, FAKE_FILE, INTERFACE_FILE, TEST_CODE

type EngineCode = dict[str, list[Token]]

USE_CASES = "use-cases"
ADAPTERS = "adapters"
COMMON = "common"
BEHIND_THE_INTERFACE = (USE_CASES, ADAPTERS, COMMON)
ENTER_THE_ENGINE = f"enter the engine only through {ENGINE}/{INTERFACE_FILE}"
USE_CASE_RULES = {
    USE_CASES: "a use case never imports another use case",
    ADAPTERS: "an adapter never imports a use case",
    COMMON: "common never imports a use case",
}


def is_behind_the_interface(name: str) -> bool:
    return name.partition("/")[0] in BEHIND_THE_INTERFACE and not TEST_CODE.search(name)


def rule_inside(name: str, imported: str) -> str | None:
    part, unit, *_ = name.split("/")
    imported_part, imported_unit, *_ = [*imported.split("/"), ""]
    is_itself = (part, unit) == (imported_part, imported_unit)
    if imported == INTERFACE_FILE or (imported_part == USE_CASES and not is_itself):
        return USE_CASE_RULES[part]
    if part == imported_part == ADAPTERS and not is_itself:
        return "an adapter never imports another adapter"
    return None


def interface_passed(name: str, imported: str, files: EngineCode) -> str | None:
    folder = imported.partition("/")[0]
    interface = f"{folder}/{INTERFACE_FILE}"
    if interface not in files or imported == interface:
        return None
    is_inside = name.startswith(f"{folder}/")
    if is_inside and (TEST_CODE.search(imported) or not TEST_CODE.search(name)):
        return None
    return interface


def import_error(name: str, imported: str, target: str, files: EngineCode) -> str | None:
    if FAKE_FILE.search(imported):
        return None if TEST_CODE.search(name) else f"only tests may import a fake, not '{target}'"
    if is_behind_the_interface(name):
        if rule := rule_inside(name, imported):
            return f"{rule}, so not '{target}'"
    elif name != INTERFACE_FILE and is_behind_the_interface(imported):
        return f"{ENTER_THE_ENGINE}, not '{target}'"
    if interface := interface_passed(name, imported, files):
        return f"import the deep module only through {ENGINE}/{interface}, not '{target}'"
    return None


def check_imports(name: str, files: EngineCode) -> Iterator[str]:
    for line, target in imports(files[name]):
        if target.startswith("."):
            imported = imported_file(name, target)
            if error := import_error(name, imported, target, files):
                yield f"{ENGINE}/{name}:{line}: {error}"
