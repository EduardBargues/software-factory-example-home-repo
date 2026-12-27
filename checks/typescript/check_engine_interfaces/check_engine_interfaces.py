import json
import posixpath
import re
from collections.abc import Iterator

from checks.typescript.engine_code import EDGE, Token, code_tokens, imports
from checks.typescript.engine_files import (
    BASELINE,
    DSL_FILE,
    ENGINE,
    FAKE_FILE,
    INTERFACE_FILE,
    TEST_CODE,
    counted_files,
    engine_files,
)

USE_CASES = "use-cases"
ADAPTERS = "adapters"
COMMON = "common"
BEHIND_THE_INTERFACE = (USE_CASES, ADAPTERS, COMMON)
ENTER_THE_ENGINE = f"enter the engine only through {ENGINE}/{INTERFACE_FILE}"
NO_USE_CASE = {
    USE_CASES: "a use case never imports another use case",
    ADAPTERS: "an adapter never imports a use case",
    COMMON: "common never imports a use case",
}
STRING = '"'
RE_EXPORT = re.compile(
    r"""(?:
        import\ (?:(?:type\ )?[\w$ ,*{}]+\ from\ )?"\ (?:with\ \{\ [\w$ ,:"]*\}\ )?
      | export\ (?:type\ )?\{\ [\w$ ,"]*\}\ (?:from\ "\ (?:with\ \{\ [\w$ ,:"]*\}\ )?)?
      | export\ (?:type\ )?\*\ (?:as\ [\w$"]+\ )?from\ "\ (?:with\ \{\ [\w$ ,:"]*\}\ )?
    )(?:;\ )?""",
    re.VERBOSE,
)


def is_behind_the_interface(name: str) -> bool:
    return name.partition("/")[0] in BEHIND_THE_INTERFACE and not TEST_CODE.search(name)


def rule_inside(name: str, imported: str) -> str | None:
    part, unit, *_ = name.split("/")
    imported_part, imported_unit, *_ = [*imported.split("/"), ""]
    is_itself = (part, unit) == (imported_part, imported_unit)
    if imported == INTERFACE_FILE or (imported_part == USE_CASES and not is_itself):
        return NO_USE_CASE[part]
    if part == imported_part == ADAPTERS and not is_itself:
        return "an adapter never imports another adapter"
    return None


def interface_passed(name: str, imported: str, files: dict[str, list[Token]]) -> str | None:
    folder = imported.partition("/")[0]
    interface = f"{folder}/{INTERFACE_FILE}"
    if interface not in files or imported == interface:
        return None
    is_inside = name.startswith(f"{folder}/")
    if is_inside and (TEST_CODE.search(imported) or not TEST_CODE.search(name)):
        return None
    return interface


def import_error(
    name: str, imported: str, target: str, files: dict[str, list[Token]]
) -> str | None:
    if FAKE_FILE.search(imported):
        may_import = DSL_FILE.search(name) or FAKE_FILE.search(name)
        return None if may_import else f"only a DSL may import a fake, not '{target}'"
    if is_behind_the_interface(name):
        if rule := rule_inside(name, imported):
            return f"{rule}, so not '{target}'"
    elif name != INTERFACE_FILE and is_behind_the_interface(imported):
        return f"{ENTER_THE_ENGINE}, not '{target}'"
    if interface := interface_passed(name, imported, files):
        return f"import the deep module only through {ENGINE}/{interface}, not '{target}'"
    return None


def check_imports(name: str, files: dict[str, list[Token]]) -> Iterator[str]:
    for line, target, _ in imports(files[name]):
        if target.startswith("."):
            imported = posixpath.normpath(posixpath.join(posixpath.dirname(name), target))
            if error := import_error(name, imported, target, files):
                yield f"{ENGINE}/{name}:{line}: {error}"


def first_logic(code: list[Token]) -> Token | None:
    tokens = [token for token in code if token is not EDGE]
    text = "".join(f"{STRING if token.is_string else token.text} " for token in tokens)
    position = 0
    while found := RE_EXPORT.match(text, position):
        position = found.end()
    index = text.count(" ", 0, position)
    return tokens[index] if index < len(tokens) else None


def check_shape(
    interface: str, files: dict[str, list[Token]], composition_roots: list[str]
) -> Iterator[str]:
    if logic := first_logic(files[interface]):
        yield (
            f"{ENGINE}/{interface}:{logic.line}: an interface file holds only imports and "
            "re-exports; move this to a file behind it"
        )
    folder = interface.removesuffix(INTERFACE_FILE)
    has_code = any(
        first_logic(files[name])
        for name in counted_files(files, composition_roots)
        if name.startswith(folder) and posixpath.basename(name) != INTERFACE_FILE
    )
    if not has_code:
        yield (
            f"{ENGINE}/{interface}:1: there is no code behind this interface file; a deep module "
            f"has at least one file with its logic in {ENGINE}/{folder}"
        )


def main() -> int:
    files = {
        name: code_tokens((ENGINE / name).read_text(encoding="utf-8"))
        for name in engine_files()
        if name.endswith(".ts")
    }
    composition_roots = json.loads(BASELINE.read_text(encoding="utf-8"))["composition_roots"]
    errors: list[str] = []
    for name, code in files.items():
        errors.extend(
            f"{ENGINE}/{name}:{token.line}: the check can't read this line"
            for token in code
            if token.is_error
        )
        errors.extend(check_imports(name, files))
        if posixpath.basename(name) == INTERFACE_FILE:
            errors.extend(check_shape(name, files, composition_roots))
    for error in errors:
        print(error)
    return 1 if errors else 0
