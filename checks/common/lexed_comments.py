import re
from collections.abc import Iterator

from pygments.lexer import Lexer
from pygments.lexers import (
    BashLexer,
    JavascriptLexer,
    TerraformLexer,
    TOMLLexer,
    TypeScriptLexer,
    YamlLexer,
)
from pygments.token import Comment, Operator, String, _TokenType, is_token_subtype

LEXERS: dict[str, type[Lexer]] = {
    "shell": BashLexer,
    "yaml": YamlLexer,
    "toml": TOMLLexer,
    "javascript": JavascriptLexer,
    "typescript": TypeScriptLexer,
    "hcl": TerraformLexer,
}

HEREDOC_OPENER = re.compile(r"(?<!<)<<(-?)[ \t]*(['\"]?)\\?([A-Za-z_][A-Za-z0-9_]*)\2")
EMBEDDED_BLOCK = re.compile(r"^(\s*(?:-\s+)?)(run|script):\s*[|>][-+0-9]*\s*(?:#.*)?$")
EMBEDDED_LANGUAGE = {"run": "shell", "script": "javascript"}
PINNED_USES_VERSION = re.compile(
    r"^\s*(?:-\s+)?uses:\s*[\w.-]+/[\w./-]+@[0-9a-f]{40}\s+#\s*v\d+(?:\.\d+){0,2}\s*$"
)

type Found = tuple[int, str]


def lexer_tokens(lexer: type[Lexer], source: str) -> Iterator[tuple[int, _TokenType, str]]:
    line = 1
    for kind, value in lexer(stripnl=False, ensurenl=True).get_tokens(source):
        yield line, kind, value
        line += value.count("\n")


def tokens(language: str, source: str) -> Iterator[tuple[int, _TokenType, str]]:
    return lexer_tokens(LEXERS[language], source)


def lexed(language: str, source: str) -> list[Found]:
    found: list[Found] = []
    open_block = False
    for line, kind, value in tokens(language, source):
        multiline = is_token_subtype(kind, Comment.Multiline)
        if not is_token_subtype(kind, Comment) or is_token_subtype(kind, Comment.Hashbang):
            open_block = False
        elif open_block and multiline:
            start, text = found[-1]
            found[-1] = (start, text + value)
            open_block = not found[-1][1].rstrip().endswith("*/")
        else:
            found.append((line, value))
            open_block = multiline and not value.rstrip().endswith("*/")
    return [(line, text.strip()) for line, text in found]


def heredoc_openers(line: str) -> list[re.Match[str]]:
    candidates = list(HEREDOC_OPENER.finditer(line))
    if not candidates:
        return []
    code: set[int] = set()
    offset = 0
    for _, kind, value in tokens("shell", line):
        in_text = is_token_subtype(kind, String) or is_token_subtype(kind, Comment)
        if not in_text or value.startswith("<<"):
            code.update(range(offset, offset + len(value)))
        offset += len(value)
    return [match for match in candidates if match.start() in code]


def mask_heredocs(source: str) -> str:
    masked: list[str] = []
    pending: list[tuple[str, bool]] = []
    for line in source.split("\n"):
        if pending:
            word, strip_tabs = pending[0]
            if (line.lstrip("\t") if strip_tabs else line) == word:
                pending.pop(0)
                masked.append(line)
            else:
                masked.append("")
            continue
        openers = heredoc_openers(line)
        code = line
        for match in reversed(openers):
            code = code[: match.start()] + " " * len(match[0]) + code[match.end() :]
        pending = [(match[3], match[1] == "-") for match in openers]
        masked.append(code)
    return "\n".join(masked)


def regex_operand_end(line: str, start: int) -> int:
    depth = 0
    quote = ""
    index = start
    while index < len(line):
        char = line[index]
        if quote:
            quote = "" if char == quote else quote
        elif char == "\\":
            index += 1
        elif char in "'\"":
            quote = char
        elif char == "(":
            depth += 1
        elif char == ")" and depth:
            depth -= 1
        elif char.isspace() and not depth:
            break
        index += 1
    return min(index, len(line))


def regex_operands(line: str) -> Iterator[tuple[int, int]]:
    offset = 0
    previous = ""
    for _, kind, value in tokens("shell", line):
        if previous == "=" and value == "~" and not is_token_subtype(kind, String):
            start = offset + 1
            while start < len(line) and line[start] in " \t":
                start += 1
            yield start + 1, regex_operand_end(line, start)
        is_code = not (is_token_subtype(kind, String) or is_token_subtype(kind, Comment))
        previous = value if is_code and is_token_subtype(kind, Operator) else ""
        offset += len(value)


def mask_regex_operands(source: str) -> str:
    masked: list[str] = []
    for line in source.split("\n"):
        code = line
        for start, end in regex_operands(line) if "=~" in line else []:
            code = code[:start] + code[start:end].replace("#", "_") + code[end:]
        masked.append(code)
    return "\n".join(masked)


def shell(source: str) -> list[Found]:
    return lexed("shell", mask_regex_operands(mask_heredocs(source)))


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
        indent = len(content[0]) - len(content[0].lstrip()) if content else 0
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
