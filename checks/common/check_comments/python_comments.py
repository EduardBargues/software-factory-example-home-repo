import ast
import io
import tokenize

from checks.common.check_comments.comment import Comment, DetectionError
from checks.common.check_comments.directives import is_directive


def script_metadata_lines(source: bytes) -> set[int]:
    lines = source.decode(errors="replace").splitlines()
    start = 1 if lines and lines[0].startswith("#!") else 0
    if len(lines) <= start or lines[start].rstrip() != "# /// script":
        return set()
    for end in range(start + 1, len(lines)):  # pragma: no mutate
        if not lines[end].startswith("#"):
            return set()
        if lines[end].rstrip() == "# ///":
            return set(range(end + 2))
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
