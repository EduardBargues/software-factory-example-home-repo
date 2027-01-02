import re
from pathlib import Path

from checks.common import lexed_comments
from checks.common.check_comments.comment import Comment, DetectionError
from checks.common.check_comments.directives import is_directive
from checks.common.check_comments.python_comments import python_comments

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


def is_python(path: Path, source: bytes) -> bool:
    if path.suffix in PYTHON_SUFFIXES:
        return True
    return path.suffix == "" and bool(PYTHON_SHEBANG.match(source))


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
        text = source.decode("utf-8")  # pragma: no mutate
    except UnicodeDecodeError as error:
        raise DetectionError(str(error)) from error
    found = lexed_comments.comments(language, text)
    return sorted(
        Comment(line, first_line(comment)) for line, comment in found if not is_directive(comment)
    )


def first_line(comment: str) -> str:
    return next(
        (line.strip() for line in comment.splitlines() if line.strip()),
        comment,  # pragma: no mutate
    )
