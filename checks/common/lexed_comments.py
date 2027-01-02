import re
from collections.abc import Iterator
from functools import partial
from itertools import takewhile

from checks.common.lexed_tokens import Found, lexed
from checks.common.shell_masks import shell

EMBEDDED_BLOCK = re.compile(r"^(\s*(?:-\s+)?)(run|script):\s*[|>][-+0-9]*\s*(?:#.*)?$")
EMBEDDED_LANGUAGE = {"run": "shell", "script": "javascript"}
PINNED_USES_VERSION = re.compile(
    r"^\s*(?:-\s+)?uses:\s*[\w.-]+/[\w./-]+@[0-9a-f]{40}\s+#\s*v\d+(?:\.\d+){0,2}\s*$"
)


def embedded_blocks(source: str) -> Iterator[tuple[int, str, str]]:
    lines = source.split("\n")
    numbered = iter(enumerate(lines, 1))
    for start, line in numbered:
        opener = EMBEDDED_BLOCK.match(line)
        if not opener:
            continue
        content = [rest for rest in lines[start:] if rest.strip()]
        if not content:
            return
        indent = len(content[0]) - len(content[0].lstrip())
        if indent <= len(opener[1]):
            continue
        body = list(takewhile(partial(_inside, indent), lines[start:]))
        for _ in body:
            next(numbered)
        yield start, EMBEDDED_LANGUAGE[opener[2]], "\n".join(rest[indent:] for rest in body)


def _inside(indent: int, line: str) -> bool:
    return not line.strip() or len(line) - len(line.lstrip()) >= indent


def yaml(source: str) -> list[Found]:
    lines = source.split("\n")
    found = [
        (line, text)
        for line, text in lexed("yaml", source)
        if not PINNED_USES_VERSION.match(lines[line - 1])
    ]
    for offset, language, body in embedded_blocks(source):
        inner = shell(body) if language == "shell" else lexed(language, body)
        found.extend((offset + line, text) for line, text in inner)
    return found


def full_lines(source: str, markers: tuple[str, ...]) -> list[Found]:
    return [
        (number, line.strip())
        for number, line in enumerate(source.split("\n"), 1)
        if line.lstrip().startswith(markers)
    ]


def comments(language: str, source: str) -> list[Found]:
    if language == "shell":
        return shell(source)
    if language == "yaml":
        return yaml(source)
    if language == "hash-lines":
        return full_lines(source, ("#",))
    if language == "ini":
        return full_lines(source, ("#", ";"))
    return lexed(language, source)
