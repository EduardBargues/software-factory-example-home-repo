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
from pygments.token import Comment, _TokenType, is_token_subtype

LEXERS: dict[str, type[Lexer]] = {
    "shell": BashLexer,
    "yaml": YamlLexer,
    "toml": TOMLLexer,
    "javascript": JavascriptLexer,
    "typescript": TypeScriptLexer,
    "hcl": TerraformLexer,
}

type Found = tuple[int, str]


def lexer_tokens(lexer: type[Lexer], source: str) -> Iterator[tuple[int, _TokenType, str]]:
    line = 1
    for kind, value in lexer(stripnl=False).get_tokens(source):
        yield line, kind, value
        line += value.count("\n")


def tokens(language: str, source: str) -> Iterator[tuple[int, _TokenType, str]]:
    return lexer_tokens(LEXERS[language], source)


def lexed(language: str, source: str) -> list[Found]:
    found: list[Found] = []
    open_block = False  # pragma: no mutate
    for line, kind, value in tokens(language, source):
        multiline = is_token_subtype(kind, Comment.Multiline)
        if not is_token_subtype(kind, Comment) or is_token_subtype(kind, Comment.Hashbang):
            open_block = False  # pragma: no mutate
        elif open_block and multiline:
            start, text = found[-1]
            found[-1] = (start, text + value)
            open_block = not found[-1][1].endswith("*/")
        else:
            found.append((line, value))
            open_block = multiline and not value.endswith("*/")
    return [(line, text.strip()) for line, text in found]
