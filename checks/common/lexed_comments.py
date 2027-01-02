import re
from collections.abc import Iterator

from checks.common.lexed_tokens import Found, lexed
from checks.common.shell_masks import shell

EMBEDDED_BLOCK = re.compile(r"^(\s*(?:-\s+)?)(run|script):\s*[|>][-+0-9]*\s*(?:#.*)?$")
EMBEDDED_LANGUAGE = {"run": "shell", "script": "javascript"}
PINNED_USES_VERSION = re.compile(
    r"^\s*(?:-\s+)?uses:\s*[\w.-]+/[\w./-]+@[0-9a-f]{40}\s+#\s*v\d+(?:\.\d+){0,2}\s*$"
)


def embedded_blocks(source: str) -> Iterator[tuple[int, str, str]]:
    lines = source.split("\n")
    index = 0
    while index < len(lines):
        opener = EMBEDDED_BLOCK.match(lines[index])
        index += 1
        if not opener:
            continue
        start = index
        content = [line for line in lines[start:] if line.strip()]
        if not content:
            return
        indent = len(content[0]) - len(content[0].lstrip())
        if indent <= len(opener[1]):
            continue
        while index < len(lines) and (
            not lines[index].strip() or len(lines[index]) - len(lines[index].lstrip()) >= indent
        ):
            index += 1
        body = "\n".join(line[indent:] for line in lines[start:index])
        yield start, EMBEDDED_LANGUAGE[opener[2]], body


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
