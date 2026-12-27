import json
import posixpath
import re
from collections.abc import Iterator
from typing import NamedTuple

from checks.common.git_base import merge_base, text_at
from checks.typescript.check_engine_test_conventions.engine_code import Token, code_tokens
from checks.typescript.engine_files import (
    DSL_FILE,
    ENGINE,
    FAKE_FILE,
    TEST_CODE,
    TEST_FILE,
    engine_files,
)

RATCHET_LIST = ENGINE / "unmigrated-tests.json"
NODE_TEST_FILE = re.compile(
    r"(^|/)test/.*\.[cm]?[jt]s$|(^|/)test-[^/]*\.[cm]?[jt]s$|(^|[/._-])test\.[cm]?[jt]s$"
)
INTERFACE_FILE = "interface.ts"
TESTS_FOLDER = "tests"
FAKES_FOLDER = "fakes"
UNMIGRATED_MODULES = ("claude-settings", "task-skills")
TEST_RUNNER = "node:test"
ASSERTIONS = "node:assert"
LIBRARIES = (TEST_RUNNER, ASSERTIONS, f"{ASSERTIONS}/strict")


class InvalidRatchetListError(Exception):
    pass


class TestHome(NamedTuple):
    dsl_folder: str
    interface: str


def imports(code: list[Token]) -> Iterator[tuple[int, str]]:
    start = 0
    for index, token in enumerate(code):
        previous = code[index - 1]
        if token.reads("import", "export"):
            start = index
        if token.is_string and previous.reads("from", "import"):
            yield code[start].line, token.text[1:-1]
        elif token.reads("(") and previous.reads("import", "require"):
            target = code[index + 1]
            quoted = target.is_string and target.text[0] in "\"'"
            yield token.line, target.text[1:-1] if quoted else target.text


def home_of(name: str) -> TestHome | None:
    top, _, rest = name.partition("/")
    folder, _, file = rest.partition("/")
    if not file:
        return None
    if top == TESTS_FOLDER and folder != FAKES_FOLDER:
        return TestHome(f"{TESTS_FOLDER}/{folder}", INTERFACE_FILE)
    if top in UNMIGRATED_MODULES and folder == TESTS_FOLDER:
        return TestHome(top, f"{top}/{INTERFACE_FILE}")
    return None


def is_allowed(target: str, name: str, home: TestHome) -> bool:
    if not target.startswith("."):
        return target in LIBRARIES
    imported = posixpath.normpath(posixpath.join(posixpath.dirname(name), target))
    is_dsl = posixpath.dirname(imported) == home.dsl_folder and DSL_FILE.search(imported)
    is_fake = FAKE_FILE.search(imported)
    return bool(is_dsl or is_fake) or imported == home.interface


def check_imports(code: list[Token], name: str, home: TestHome) -> list[str]:
    path = f"{ENGINE}/{name}"
    interface = f"{ENGINE}/{home.interface}"
    errors = [
        f"{path}:{line}: import only {TEST_RUNNER}, {ASSERTIONS}, a DSL in "
        f"{ENGINE}/{home.dsl_folder}/, a fake in {ENGINE}/{TESTS_FOLDER}/{FAKES_FOLDER}/ and "
        f"{interface}, not '{target}'"
        for line, target in imports(code)
        if not is_allowed(target, name, home)
    ]
    if home.interface not in engine_files():
        errors.append(f"{path}:1: there is no interface file; add {interface}")
    return errors


def check_file(name: str) -> list[str]:
    path = f"{ENGINE}/{name}"
    if not TEST_FILE.search(name):
        return [f"{path}:1: name the test file <scenarios>.test.ts"]
    code = code_tokens((ENGINE / name).read_text(encoding="utf-8"))
    errors = [
        f"{path}:{token.line}: the check can't read this line" for token in code if token.is_error
    ]
    home = home_of(name)
    if home:
        errors.extend(check_imports(code, name, home))
    else:
        errors.append(f"{path}:1: move the test to {ENGINE}/{TESTS_FOLDER}/<use case>/")
    return list(dict.fromkeys(errors))


def ratchet_entries(text: str) -> list[str]:
    ratchet_list: object = json.loads(text)
    files: object = ratchet_list.get("files") if isinstance(ratchet_list, dict) else None
    if not isinstance(files, list):
        raise InvalidRatchetListError
    entries = [entry for entry in files if isinstance(entry, str)]
    if len(entries) != len(files):
        raise InvalidRatchetListError
    return entries


def check_ratchet_list(entries: list[str]) -> list[str]:
    base = merge_base()
    previous = text_at(base, RATCHET_LIST)
    allowed = entries if previous is None else ratchet_entries(previous)
    present = engine_files()
    added = [
        f"{RATCHET_LIST}: '{entry}' is not on the list in {base}. The list may only shrink; "
        f"put the test in {ENGINE}/{TESTS_FOLDER}/<use case>/ and import the engine only through "
        "its interface instead."
        for entry in entries
        if entry not in allowed
    ]
    gone = [
        f"{RATCHET_LIST}: '{entry}' is gone; remove it from the list."
        for entry in entries
        if entry not in present
    ]
    return added + gone


def find_errors() -> list[str]:
    if not RATCHET_LIST.is_file():
        return [f"{RATCHET_LIST} is missing. Restore it from the default branch."]
    try:
        entries = ratchet_entries(RATCHET_LIST.read_text(encoding="utf-8"))
    except InvalidRatchetListError:
        return [f'{RATCHET_LIST} must be {{"files": [<test file>, ...]}}']
    errors = check_ratchet_list(entries)
    for name in engine_files():
        is_helper = DSL_FILE.search(name) or FAKE_FILE.search(name)
        is_test = name.endswith(".ts") and TEST_CODE.search(name) and not is_helper
        if (is_test or NODE_TEST_FILE.search(name)) and name not in entries:
            errors.extend(check_file(name))
    return errors


def main() -> int:
    errors = find_errors()
    for error in errors:
        print(error)
    return 1 if errors else 0
