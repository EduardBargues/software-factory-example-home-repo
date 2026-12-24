import json
import posixpath
import re
import tomllib
from collections.abc import Iterator
from pathlib import Path
from typing import NamedTuple

from pygments.token import Comment, Error, String, is_token_subtype

from checks.common.git_base import merge_base, text_at
from checks.common.lexed_comments import tokens
from checks.typescript.engine_files import DSL_FILE, ENGINE, TEST_FILE, engine_files

CONFIG = Path("pyproject.toml")
RATCHET_LIST = ENGINE / "unmigrated-tests.json"
NODE_TEST_FILE = re.compile(
    r"(^|/)test/.*\.[cm]?[jt]s$|(^|/)test-[^/]*\.[cm]?[jt]s$|(^|[/._-])test\.[cm]?[jt]s$"
)
TEST_RUNNER = "node:test"
TEST_FUNCTIONS = ("test", "it")
TEST_NAME = re.compile(r"[\"'`]when \S")
DSL = ("given", "when", "then")
MOCK_RECORDS = ("calls", "callCount", "accesses", "accessCount")
BRACKETS = {"(": 1, "[": 1, "{": 1, "${": 1, ")": -1, "]": -1, "}": -1}


class InvalidSeamsError(Exception):
    pass


class Token(NamedTuple):
    line: int
    text: str
    is_text: bool = False
    is_error: bool = False

    def reads(self, *texts: str) -> bool:
        return not self.is_text and self.text in texts


EDGE = Token(0, "")


def code_tokens(source: str) -> list[Token]:
    found = [
        Token(
            line,
            value,
            is_token_subtype(kind, String) and value not in BRACKETS,
            is_token_subtype(kind, Error),
        )
        for line, kind, value in tokens("typescript", source)
        if not is_token_subtype(kind, Comment)
    ]
    return [EDGE, *(token for token in found if token.is_text or token.text.strip()), EDGE, EDGE]


def arguments(code: list[Token], opening: int) -> list[list[Token]]:
    found: list[list[Token]] = [[]]
    depth = 0
    for token in code[opening:]:
        depth += 0 if token.is_text else BRACKETS.get(token.text, 0)
        if depth == 0:
            break
        if depth == 1 and token.reads(","):
            found.append([])
        else:
            found[-1].append(token)
    found[0] = found[0][1:]
    return [argument for argument in found if argument]


def imports(code: list[Token]) -> Iterator[tuple[int, str, list[Token]]]:
    start = 0
    for index, token in enumerate(code):
        previous = code[index - 1]
        if token.reads("import", "export"):
            start = index
        if token.is_text and previous.reads("from", "import"):
            yield code[start].line, token.text[1:-1], code[start:index]
        elif token.reads("(") and previous.reads("import", "require"):
            target = code[index + 1]
            quoted = target.is_text and target.text[0] in "\"'"
            yield token.line, target.text[1:-1] if quoted else target.text, []


def test_functions(code: list[Token]) -> set[str]:
    names = set(TEST_FUNCTIONS)
    for _, target, clause in imports(code):
        if target != TEST_RUNNER:
            continue
        for index, token in enumerate(clause):
            is_default = clause[index - 1].reads("import") and token.text.isidentifier()
            if is_default and not token.reads("type"):
                names.add(token.text)
            if token.reads("as") and clause[index - 1].reads("default", *TEST_FUNCTIONS):
                names.add(clause[index + 1].text)
    return names


def test_calls(code: list[Token]) -> Iterator[tuple[int, list[list[Token]]]]:
    names = test_functions(code)
    for index, token in enumerate(code):
        if not token.reads(*names):
            continue
        opening = index + 3 if code[index + 1].reads(".") else index + 1
        if opening >= len(code) or not code[opening].reads("("):
            continue
        args = arguments(code, opening)
        if len(args) > 1 or not code[index - 1].reads("."):
            yield token.line, args


def check_body(body: list[Token], path: str) -> list[str]:
    errors: list[str] = []
    for index, token in enumerate(body):
        if token.reads("assert"):
            errors.append(f"{path}:{token.line}: assert through the `then` DSL, not a bare assert")
        before = [earlier for earlier in body[:index][-4:] if not earlier.reads("?")][-2:]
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


def is_allowed(target: str, name: str, module: str, seam: str | None) -> bool:
    if not target.startswith("."):
        return target == TEST_RUNNER
    imported = posixpath.normpath(posixpath.join(posixpath.dirname(name), target))
    is_dsl = posixpath.dirname(imported) == module and DSL_FILE.search(imported) is not None
    return is_dsl or imported == seam


def check_imports(code: list[Token], name: str, seams: dict[str, str]) -> list[str]:
    module = name.partition("/tests/")[0]
    seam = seams.get(module)
    shown = f"{ENGINE}/{seam}" if seam else f"none declared in {CONFIG}"
    return [
        f"{ENGINE}/{name}:{line}: import only {TEST_RUNNER}, the module's DSL and its seam "
        f"({shown}), not '{target}'"
        for line, target, _ in imports(code)
        if not is_allowed(target, name, module, seam)
    ]


def check_file(name: str, seams: dict[str, str]) -> list[str]:
    path = f"{ENGINE}/{name}"
    if not TEST_FILE.search(name):
        return [f"{path}:1: Node runs this file as a test; name it <scenarios>.test.ts"]
    code = code_tokens((ENGINE / name).read_text(encoding="utf-8"))
    errors = [
        f"{path}:{token.line}: the check can't read this line" for token in code if token.is_error
    ]
    if "/tests/" in name:
        errors.extend(check_imports(code, name, seams))
    else:
        errors.append(f"{path}:1: move the test to its module's tests/ folder")
    calls = list(test_calls(code))
    if not calls:
        errors.append(f"{path}:1: the file holds no scenario")
    errors.extend(error for line, args in calls for error in check_test(line, args, path))
    return list(dict.fromkeys(errors))


def read_seams() -> list[str]:
    config = tomllib.loads(CONFIG.read_text(encoding="utf-8"))
    seams: object = config.get("tool", {}).get("check-engine-test-conventions", {}).get("seams", [])
    if not isinstance(seams, list):
        raise InvalidSeamsError
    names = [seam for seam in seams if isinstance(seam, str)]
    if len(names) != len(seams):
        raise InvalidSeamsError
    return names


def check_seams(seams: list[str]) -> list[str]:
    modules = [posixpath.dirname(seam) for seam in seams]
    return [
        f"{CONFIG}: {ENGINE}/{module} declares more than one seam; a module has one seam"
        for module in sorted(set(modules))
        if modules.count(module) > 1
    ]


def ratchet_entries(text: str) -> list[str]:
    files: list[str] = json.loads(text)["files"]
    return files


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
        seams = read_seams()
    except InvalidSeamsError:
        return [f"seams in {CONFIG} must be a list of files under {ENGINE}/"]
    entries = ratchet_entries(RATCHET_LIST.read_text(encoding="utf-8"))
    errors = check_seams(seams) + check_ratchet_list(entries)
    by_module = {posixpath.dirname(seam): seam for seam in seams}
    for name in engine_files():
        is_test = name.endswith(".ts") and TEST_FILE.search(name) and not DSL_FILE.search(name)
        if (is_test or NODE_TEST_FILE.search(name)) and name not in entries:
            errors.extend(check_file(name, by_module))
    return errors


def main() -> int:
    errors = find_errors()
    for error in errors:
        print(error)
    return 1 if errors else 0
