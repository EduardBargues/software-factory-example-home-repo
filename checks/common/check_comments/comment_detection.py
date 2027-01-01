import ast
import io
import re
import tokenize
from dataclasses import dataclass
from pathlib import Path

from checks.common import lexed_comments

PYTHON_SUFFIXES = frozenset({".py", ".pyi"})
PYTHON_SHEBANG = re.compile(rb"^#!.*\bpython[0-9.]*\b")
LANGUAGE_BY_SHEBANG = (
    (re.compile(rb"^#!.*\b(?:ba|z|da|k)?sh\b"), "shell"),
    (re.compile(rb"^#!.*\bnode\b"), "javascript"),
)

LANGUAGE_BY_SUFFIX = {
    ".sh": "shell",
    ".bash": "shell",
    ".yml": "yaml",
    ".yaml": "yaml",
    ".toml": "toml",
    ".js": "javascript",
    ".mjs": "javascript",
    ".cjs": "javascript",
    ".ts": "typescript",
    ".mts": "typescript",
    ".cts": "typescript",
    ".tf": "hcl",
    ".tfvars": "hcl",
    ".hcl": "hcl",
    ".conf": "ini",
    ".cfg": "ini",
    ".ini": "ini",
}
LANGUAGE_BY_NAME = {
    ".editorconfig": "ini",
    ".gitignore": "hash-lines",
    ".dockerignore": "hash-lines",
    ".gitattributes": "hash-lines",
    ".env": "hash-lines",
}

DIRECTIVES = (
    re.compile(r"noqa(?::\s*[A-Z]+[0-9]+(?:\s*,\s*[A-Z]+[0-9]+)*)?"),
    re.compile(r"type:\s*ignore(?:\[[\w-]+(?:\s*,\s*[\w-]+)*\])?"),
    re.compile(r"nosec(?:\s+B[0-9]+(?:\s*,\s*B[0-9]+)*)?"),
    re.compile(r"pragma:\s*no\s+cover"),
    re.compile(r"pragma: no mutate"),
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

STRYKER_DIRECTIVE = re.compile(
    r"// ?Stryker disable next-line [A-Za-z]+(?:\s*,\s*[A-Za-z]+)*:\s*(?!//)\S(?:(?!//).)*"
)

EXEMPT_DIRECTIVES = (
    "shebang",
    "noqa",
    "type: ignore",
    "nosec",
    "pragma: no cover",
    "pragma: no mutate",
    "Stryker disable next-line <mutators>: <reason>",
    "eslint-disable / oxlint-disable",
    "biome-ignore",
    "shellcheck disable=",
    "zizmor: ignore[...]",
    "gitleaks:allow",
    "@ts-expect-error",
    "SPDX licence headers",
    "# vN after a SHA-pinned uses:",
    "a leading # /// script metadata block (PEP 723)",
)


@dataclass(frozen=True, order=True)
class Comment:
    line: int
    text: str


class DetectionError(Exception):
    pass


def is_directive(text: str) -> bool:
    if STRYKER_DIRECTIVE.fullmatch(text):
        return True
    if text.startswith("/*"):
        parts = [text.removeprefix("/*").removesuffix("*/")]
    else:
        parts = text.split("//" if text.startswith("//") else "#")
    segments = [segment.strip() for segment in parts]
    segments = [segment for segment in segments if segment]
    return bool(segments) and all(
        any(pattern.fullmatch(segment) for pattern in DIRECTIVES) for segment in segments
    )


def is_python(path: Path, source: bytes) -> bool:
    if path.suffix in PYTHON_SUFFIXES:
        return True
    return path.suffix == "" and bool(PYTHON_SHEBANG.match(source))


def script_metadata_lines(source: bytes) -> set[int]:
    lines = source.decode("utf-8", errors="replace").splitlines()
    start = 1 if lines and lines[0].startswith("#!") else 0
    if len(lines) <= start or lines[start].rstrip() != "# /// script":
        return set()
    for end in range(start + 1, len(lines)):
        if not lines[end].startswith("#"):
            return set()
        if lines[end].rstrip() == "# ///":
            return set(range(start + 1, end + 2))
    return set()


def python_comments(source: bytes) -> list[Comment]:
    found: list[Comment] = []
    metadata = script_metadata_lines(source)
    try:
        for token in tokenize.tokenize(io.BytesIO(source).readline):
            if token.type != tokenize.COMMENT:
                continue
            if token.start[0] == 1 and token.string.startswith("#!"):
                continue
            if token.start[0] in metadata:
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


def language_of(path: Path, source: bytes) -> str | None:
    if is_python(path, source):
        return "python"
    name = ".env" if path.name.startswith(".env.") else path.name
    if name in LANGUAGE_BY_NAME:
        return LANGUAGE_BY_NAME[name]
    if path.suffix:
        return LANGUAGE_BY_SUFFIX.get(path.suffix)
    return next(
        (language for shebang, language in LANGUAGE_BY_SHEBANG if shebang.match(source)), None
    )


def comments_in(path: Path) -> list[Comment]:
    source = path.read_bytes()
    language = language_of(path, source)
    if language is None:
        return []
    if language == "python":
        return python_comments(source)
    try:
        text = source.decode("utf-8")
    except UnicodeDecodeError as error:
        raise DetectionError(str(error)) from error
    found = lexed_comments.comments(language, text)
    return sorted(
        Comment(line, first_line(comment)) for line, comment in found if not is_directive(comment)
    )


def first_line(comment: str) -> str:
    return next((line.strip() for line in comment.splitlines() if line.strip()), comment)
