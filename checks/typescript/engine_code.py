import posixpath
from collections.abc import Iterator
from typing import ClassVar, NamedTuple

from pygments.lexer import include, inherit
from pygments.lexers.javascript import JavascriptLexer
from pygments.token import Comment, Error, Punctuation, String, is_token_subtype

from checks.common.lexed_tokens import lexer_tokens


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


type EngineCode = dict[str, list[Token]]

EDGE = Token(0, "")


def code_tokens(source: str) -> list[Token]:
    found = [
        Token(
            line,
            value,
            is_token_subtype(kind, String) and kind is not String.Interpol,
            is_token_subtype(kind, Error),
        )
        for line, kind, value in lexer_tokens(EngineLexer, source)
        if not is_token_subtype(kind, Comment)
    ]
    return [EDGE, *(token for token in found if token.is_string or token.text.strip()), EDGE]


def called_target(code: list[Token], index: int) -> str:
    target = code[index]
    if target.is_string and target.text == "`":
        return code[index + 1].text
    return target.text[1:-1] if target.is_string else target.text


def imports(code: list[Token]) -> Iterator[tuple[int, str]]:
    start: int | None = None
    for index, token in enumerate(code):
        previous = code[index - 1]
        if token.reads("import", "export"):
            start = token.line
        if token.is_string and previous.reads("from", "import") and start is not None:
            yield start, token.text[1:-1]
        elif token.reads("(") and previous.reads("import", "require"):
            yield token.line, called_target(code, index + 1)


def imported_file(name: str, target: str) -> str:
    return posixpath.normpath(posixpath.join(posixpath.dirname(name), target))


def unreadable_lines(path: str, code: list[Token]) -> list[str]:
    return [
        f"{path}:{token.line}: the check can't read this line" for token in code if token.is_error
    ]
