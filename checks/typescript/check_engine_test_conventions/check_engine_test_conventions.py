import json
import posixpath
import re
from collections.abc import Iterator
from typing import NamedTuple

from checks.common.git_base import merge_base, text_at
from checks.typescript.check_engine_test_conventions.engine_code import (
    EDGE,
    Token,
    arguments,
    code_tokens,
)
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
TEST_FUNCTIONS = ("test", "it")
TEST_MODIFIERS = ("only", "skip", "todo", "expectFailure")
TEST_NAME = re.compile(r"([\"'`])when (?!\1)\S")
DSL = ("given", "when", "then")
MOCK_RECORDS = ("calls", "callCount", "accesses", "accessCount")


class InvalidRatchetListError(Exception):
    pass


class TestHome(NamedTuple):
    dsl_folder: str
    interface: str


def imports(code: list[Token]) -> Iterator[tuple[int, str, list[Token]]]:
    start = 0
    for index, token in enumerate(code):
        previous = code[index - 1]
        if token.reads("import", "export"):
            start = index
        if token.is_string and previous.reads("from", "import"):
            yield code[start].line, token.text[1:-1], code[start:index]
        elif token.reads("(") and previous.reads("import", "require"):
            target = code[index + 1]
            quoted = target.is_string and target.text[0] in "\"'"
            yield token.line, target.text[1:-1] if quoted else target.text, []


def imported_test_functions(code: list[Token]) -> set[str]:
    names: set[str] = set()
    for _, target, clause in imports(code):
        if target != TEST_RUNNER:
            continue
        for index, token in enumerate(clause):
            is_default = clause[index - 1].reads("import") and token.text.isidentifier()
            if token.reads(*TEST_FUNCTIONS) or (is_default and not token.reads("type")):
                names.add(token.text)
            if token.reads("as") and clause[index - 1].reads("default", *TEST_FUNCTIONS):
                names.add(clause[index + 1].text)
    return names


def test_calls(code: list[Token]) -> Iterator[tuple[int, list[list[Token]]]]:
    imported = imported_test_functions(code)
    for index, token in enumerate(code):
        is_member = code[index - 1].reads(".")
        if not token.reads(*(TEST_FUNCTIONS if is_member else imported)):
            continue
        is_modified = code[index + 1].reads(".") and code[index + 2].reads(*TEST_MODIFIERS)
        opening = index + 3 if is_modified else index + 1
        if opening >= len(code) or not code[opening].reads("("):
            continue
        args = arguments(code, opening)
        if len(args) > 1 or not is_member:
            yield token.line, args


def check_body(body: list[Token], path: str) -> list[str]:
    errors: list[str] = []
    for index, token in enumerate(body):
        if token.reads("assert"):
            errors.append(f"{path}:{token.line}: assert through the `then` DSL, not a bare assert")
        before = [earlier for earlier in body[:index][-4:] if not earlier.reads("?", "!")][-2:]
        if token.reads(*MOCK_RECORDS) and [part.text for part in before] == ["mock", "."]:
            errors.append(f"{path}:{token.line}: assert through `then`, not a mock .{token.text}")
    return errors


def check_test(line: int, args: list[list[Token]], path: str) -> list[str]:
    errors: list[str] = []
    name = "".join(token.text for token in args[0]) if args else ""
    if not TEST_NAME.match(name):
        errors.append(f"{path}:{line}: name the test with a literal: 'when <scenario>'")
    body = [EDGE, *(token for argument in args[1:] for token in argument), EDGE]
    used = {
        token.text
        for index, token in enumerate(body)
        if token.reads(*DSL) and body[index + 1].reads(".") and not body[index - 1].reads(".")
    }
    errors.extend(
        f"{path}:{line}: the test must use `{dsl}.` (given / when / then)"
        for dsl in DSL
        if dsl not in used
    )
    return errors + check_body(body, path)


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
        return target == TEST_RUNNER
    imported = posixpath.normpath(posixpath.join(posixpath.dirname(name), target))
    is_dsl = posixpath.dirname(imported) == home.dsl_folder and DSL_FILE.search(imported)
    return bool(is_dsl) or imported == home.interface


def check_imports(code: list[Token], name: str, home: TestHome) -> list[str]:
    path = f"{ENGINE}/{name}"
    interface = f"{ENGINE}/{home.interface}"
    errors = [
        f"{path}:{line}: import only {TEST_RUNNER}, a DSL in {ENGINE}/{home.dsl_folder}/ "
        f"and {interface}, not '{target}'"
        for line, target, _ in imports(code)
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
    calls = list(test_calls(code))
    if not calls:
        errors.append(f"{path}:1: the file holds no scenario")
    errors.extend(error for line, args in calls for error in check_test(line, args, path))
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
        "make the test follow the convention instead."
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
