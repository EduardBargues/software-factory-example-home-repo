import posixpath
from collections.abc import Iterator
from typing import ClassVar, NamedTuple

from pygments.lexer import include, inherit
from pygments.lexers.javascript import JavascriptLexer
from pygments.token import Comment, Error, Punctuation, String, is_token_subtype

from checks.common.lexed_comments import lexer_tokens

BRACKETS = {"(": 1, "[": 1, "{": 1, "${": 1, ")": -1, "]": -1, "}": -1}


class EngineLexer(JavascriptLexer):
    tokens: ClassVar[dict[str, list[object]]] = {
        "root": [
            (r"=>", Punctuation, "slashstartsregex"),
            (r"@", Punctuation),
            inherit,
        ],
        "interp-inside": [
            (r"\{", Punctuation, ("braces", "slashstartsregex")),
            inherit,
        ],
        "braces": [
            (r"\{", Punctuation, ("braces", "slashstartsregex")),
            (r"\}", Punctuation, "#pop"),
            include("root"),
        ],
    }


class Token(NamedTuple):
    line: int
    text: str
    is_string: bool = False
    is_error: bool = False

    def reads(self, *texts: str) -> bool:
        return not self.is_string and self.text in texts


EDGE = Token(0, "")


def code_tokens(source: str) -> list[Token]:
    found = [
        Token(
            line,
            value,
            is_token_subtype(kind, String) and not is_token_subtype(kind, String.Interpol),
            is_token_subtype(kind, Error),
        )
        for line, kind, value in lexer_tokens(EngineLexer, source)
        if not is_token_subtype(kind, Comment)
    ]
    return [EDGE, *(token for token in found if token.is_string or token.text.strip()), EDGE, EDGE]


def arguments(code: list[Token], opening: int) -> list[list[Token]]:
    found: list[list[Token]] = [[]]
    depth = 0
    for token in code[opening:]:
        depth += 0 if token.is_string else BRACKETS.get(token.text, 0)
        if depth == 0:
            break
        if depth == 1 and token.reads(","):
            found.append([])
        else:
            found[-1].append(token)
    found[0] = found[0][1:]
    return [argument for argument in found if argument]


def called_target(code: list[Token], index: int) -> str:
    target = code[index]
    if target.is_string and target.text == "`":
        return code[index + 1].text
    return target.text[1:-1] if target.is_string else target.text


def imports(code: list[Token]) -> Iterator[tuple[int, str, list[Token]]]:
    start = 0
    for index, token in enumerate(code):
        previous = code[index - 1]
        if token.reads("import", "export"):
            start = index
        if token.is_string and previous.reads("from", "import"):
            yield code[start].line, token.text[1:-1], code[start:index]
        elif token.reads("(") and previous.reads("import", "require"):
            yield token.line, called_target(code, index + 1), []


def imported_file(name: str, target: str) -> str:
    return posixpath.normpath(posixpath.join(posixpath.dirname(name), target))


def unreadable_lines(path: str, code: list[Token]) -> list[str]:
    return [
        f"{path}:{token.line}: the check can't read this line" for token in code if token.is_error
    ]
