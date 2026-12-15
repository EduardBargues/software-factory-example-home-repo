import ast
import io
import re
import tokenize
from dataclasses import dataclass
from pathlib import Path

PYTHON_SUFFIXES = frozenset({".py", ".pyi"})
PYTHON_SHEBANG = re.compile(rb"^#!.*\bpython[0-9.]*\b")

DIRECTIVES = (
    re.compile(r"noqa(?::\s*[A-Z]+[0-9]+(?:\s*,\s*[A-Z]+[0-9]+)*)?"),
    re.compile(r"type:\s*ignore(?:\[[\w-]+(?:\s*,\s*[\w-]+)*\])?"),
    re.compile(r"nosec(?:\s+B[0-9]+(?:\s*,\s*B[0-9]+)*)?"),
    re.compile(r"pragma:\s*no\s+cover"),
    re.compile(
        r"(?:eslint|oxlint)-disable(?:-next-line|-line)?(?:\s+[\w@/-]+(?:\s*,\s*[\w@/-]+)*)?"
    ),
    re.compile(r"biome-ignore(?:-all|-start|-end)?\s+[\w/]+(?:\([^)]*\))?:\s*\S.*"),
    re.compile(r"shellcheck\s+disable=SC[0-9]+(?:,SC[0-9]+)*"),
    re.compile(r"zizmor:\s*ignore\[[\w-]+\]"),
    re.compile(r"gitleaks:allow"),
    re.compile(r"@ts-expect-error"),
    re.compile(r"SPDX-License-Identifier:\s*[\w.+() -]+"),
    re.compile(r"SPDX-FileCopyrightText:\s*\S.*"),
)

EXEMPT_DIRECTIVES = (
    "shebang",
    "noqa",
    "type: ignore",
    "nosec",
    "pragma: no cover",
    "eslint-disable / oxlint-disable",
    "biome-ignore",
    "shellcheck disable=",
    "zizmor: ignore[...]",
    "gitleaks:allow",
    "@ts-expect-error",
    "SPDX licence headers",
)


@dataclass(frozen=True, order=True)
class Comment:
    line: int
    text: str


class DetectionError(Exception):
    pass


def is_directive(text: str) -> bool:
    segments = [segment.strip() for segment in text.split("#")]
    segments = [segment for segment in segments if segment]
    return bool(segments) and all(
        any(pattern.fullmatch(segment) for pattern in DIRECTIVES) for segment in segments
    )


def is_python(path: Path, source: bytes) -> bool:
    if path.suffix in PYTHON_SUFFIXES:
        return True
    return path.suffix == "" and bool(PYTHON_SHEBANG.match(source))


def python_comments(source: bytes) -> list[Comment]:
    found: list[Comment] = []
    try:
        for token in tokenize.tokenize(io.BytesIO(source).readline):
            if token.type != tokenize.COMMENT:
                continue
            if token.start[0] == 1 and token.string.startswith("#!"):
                continue
            if not is_directive(token.string):
                found.append(Comment(token.start[0], token.string))
        tree = ast.parse(source)
    except (SyntaxError, tokenize.TokenError, UnicodeDecodeError) as error:
        raise DetectionError(str(error)) from error
    owners = (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)
    for node in ast.walk(tree):
        if not isinstance(node, owners) or not node.body:
            continue
        first = node.body[0]
        if (
            isinstance(first, ast.Expr)
            and isinstance(first.value, ast.Constant)
            and isinstance(first.value.value, str)
        ):
            summary = first.value.value.strip().splitlines()[0] if first.value.value.strip() else ""
            found.append(Comment(first.lineno, f'"""{summary}"""'))
    return sorted(found)


def comments_in(path: Path) -> list[Comment]:
    source = path.read_bytes()
    if not is_python(path, source):
        return []
    return python_comments(source)
