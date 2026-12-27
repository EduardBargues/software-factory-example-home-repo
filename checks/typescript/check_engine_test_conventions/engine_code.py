from typing import ClassVar, NamedTuple

from pygments.lexer import include, inherit
from pygments.lexers.javascript import JavascriptLexer
from pygments.token import Comment, Error, Punctuation, String, is_token_subtype

from checks.common.lexed_comments import lexer_tokens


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
    return [EDGE, *(token for token in found if token.is_string or token.text.strip()), EDGE]
