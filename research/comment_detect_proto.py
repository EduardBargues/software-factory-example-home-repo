"""Throwaway prototype for issue #45: compare comment-detection approaches.

Not shipped. Usage:
    python comment_detect_proto.py ROOT [ROOT ...] [--diff] [--json OUT]

Approaches, each returning {line_no: kind} per file, kind in
{"comment", "docstring", "exempt"}:
  A  pygments   one tokenizer for every language
  B  perlang    tokenize/ast for Python, regex/scan elsewhere (decision 11),
                with heredoc and quote awareness
  N  naive      tokenize/ast for Python, line regex `(^|\\s)#` / `//` elsewhere
"""

from __future__ import annotations

import argparse
import ast
import io
import json
import re
import subprocess
import sys
import time
import tokenize
from pathlib import Path

from pygments.lexers import (
    BashLexer,
    JavascriptLexer,
    PythonLexer,
    TerraformLexer,
    TOMLLexer,
    YamlLexer,
)
from pygments.token import Comment, String

EXEMPT = re.compile(
    r"^#!|\bnoqa\b|\btype:\s*ignore\b|\bnosec\b|\bpragma:\s*no\s*cover\b"
    r"|\b(?:eslint|oxlint)-disable|\bbiome-ignore\b|SPDX-License-Identifier"
)

LANG_BY_EXT = {
    ".py": "python",
    ".sh": "shell",
    ".bash": "shell",
    ".yml": "yaml",
    ".yaml": "yaml",
    ".toml": "toml",
    ".mjs": "js",
    ".js": "js",
    ".cjs": "js",
    ".tf": "hcl",
    ".hcl": "hcl",
}


def lang_of(path: Path) -> str | None:
    lang = LANG_BY_EXT.get(path.suffix)
    if lang:
        return lang
    try:
        first = path.open(encoding="utf-8").readline()
    except (UnicodeDecodeError, OSError):
        return None
    if first.startswith("#!"):
        if "python" in first:
            return "python"
        if "sh" in first:
            return "shell"
        if "node" in first:
            return "js"
    return None


def tracked_files(root: Path) -> list[Path]:
    out = subprocess.run(
        ["git", "-C", str(root), "ls-files"], capture_output=True, text=True, check=True
    ).stdout.split()
    return [root / p for p in out if (root / p).is_file()]


def mark(result: dict[int, str], line: int, text: str, kind: str = "comment") -> None:
    if kind == "comment" and EXEMPT.search(text.strip()):
        kind = "exempt"
    if result.get(line) in (None, "exempt") or kind != "exempt":
        result[line] = kind


LEXERS = {
    "python": PythonLexer,
    "shell": BashLexer,
    "yaml": YamlLexer,
    "toml": TOMLLexer,
    "js": JavascriptLexer,
    "hcl": TerraformLexer,
}


def approach_pygments(src: str, lang: str) -> dict[int, str]:
    lexer = LEXERS[lang](stripnl=False, ensurenl=False)
    result: dict[int, str] = {}
    line = 1
    for ttype, value in lexer.get_tokens(src):
        if ttype in Comment:
            for i, part in enumerate(value.split("\n")):
                if part.strip():
                    mark(result, line + i, part)
        elif lang == "python" and ttype in String.Doc:
            for i, part in enumerate(value.split("\n")):
                if part.strip():
                    result[line + i] = "docstring"
        line += value.count("\n")
    return result


def python_tokenize_ast(src: str) -> dict[int, str]:
    result: dict[int, str] = {}
    for tok in tokenize.generate_tokens(io.StringIO(src).readline):
        if tok.type == tokenize.COMMENT:
            mark(result, tok.start[0], tok.string)
    tree = ast.parse(src)
    for node in ast.walk(tree):
        if isinstance(
            node, (ast.Module, ast.ClassDef, ast.FunctionDef, ast.AsyncFunctionDef)
        ):
            body = node.body
            if (
                body
                and isinstance(body[0], ast.Expr)
                and isinstance(body[0].value, ast.Constant)
                and isinstance(body[0].value.value, str)
            ):
                d = body[0]
                lines = src.split("\n")
                for ln in range(d.lineno, (d.end_lineno or d.lineno) + 1):
                    if lines[ln - 1].strip():
                        result[ln] = "docstring"
    return result


HEREDOC = re.compile(r"<<(-?)\s*(['\"]?)\\?([A-Za-z_][A-Za-z0-9_]*)\2")


def hash_outside_quotes(line: str, start_in: str | None = None) -> tuple[int, str | None]:
    """Index of the first comment `#` (preceded by start or whitespace) outside
    quotes, plus the quote still open at end of line (for multi-line strings)."""
    q = start_in
    i = 0
    while i < len(line):
        c = line[i]
        if q:
            if c == "\\" and q == '"':
                i += 2
                continue
            if c == q:
                q = None
        elif c in "'\"":
            q = c
        elif c == "#" and (i == 0 or line[i - 1] in " \t"):
            return i, None
        i += 1
    return -1, q


def regex_hash_lang(src: str, heredocs: bool, multiline_quotes: bool) -> dict[int, str]:
    result: dict[int, str] = {}
    terminator: tuple[str, bool] | None = None
    q: str | None = None
    for n, line in enumerate(src.split("\n"), 1):
        if terminator:
            word, strip = terminator
            if (line.lstrip("\t") if strip else line) == word:
                terminator = None
            continue
        idx, q2 = hash_outside_quotes(line, q if multiline_quotes else None)
        q = q2 if multiline_quotes else None
        if idx >= 0:
            mark(result, n, line[idx:])
            code = line[:idx]
        else:
            code = line
        if heredocs:
            m = HEREDOC.search(code)
            if m and "<<<" not in code:
                terminator = (m.group(3), m.group(1) == "-")
    return result


def js_scan(src: str) -> dict[int, str]:
    """Simple scanner: strings ' \" ` (with ${} nesting) and // /* */; regex
    literals are recognised after an operator-ish previous token."""
    result: dict[int, str] = {}
    i, n, line = 0, len(src), 1
    stack: list[str] = []
    prev = ""
    while i < n:
        c = src[i]
        nxt = src[i + 1] if i + 1 < n else ""
        top = stack[-1] if stack else None
        if top in ("'", '"'):
            if c == "\\":
                i += 2
                continue
            if c == top or c == "\n":
                stack.pop()
                prev = "x"
        elif top == "`":
            if c == "\\":
                i += 2
                continue
            if c == "`":
                stack.pop()
                prev = "x"
            elif c == "$" and nxt == "{":
                stack.append("{")
                i += 2
                continue
        else:
            if c == "/" and nxt == "/":
                end = src.find("\n", i)
                end = n if end < 0 else end
                if not (line == 1 and src.startswith("#!")):
                    mark(result, line, src[i:end])
                i = end
                continue
            if c == "/" and nxt == "*":
                end = src.find("*/", i + 2)
                end = n if end < 0 else end + 2
                body = src[i:end]
                for k, part in enumerate(body.split("\n")):
                    if part.strip():
                        mark(result, line + k, part)
                line += body.count("\n")
                i = end
                continue
            if c == "/" and (prev == "" or prev in "(,=:[!&|?{};+-*%<>~^"):
                j = i + 1
                cls = False
                while j < n and src[j] != "\n":
                    if src[j] == "\\":
                        j += 2
                        continue
                    if src[j] == "[":
                        cls = True
                    elif src[j] == "]":
                        cls = False
                    elif src[j] == "/" and not cls:
                        break
                    j += 1
                i = j + 1
                prev = "x"
                continue
            if c == "#" and i == 0 and nxt == "!":
                end = src.find("\n")
                mark(result, 1, src[:end])
                i = end
                continue
            if c in "'\"`":
                stack.append(c)
            elif c == "{":
                stack.append("{")
            elif c == "}" and top == "{":
                stack.pop()
            if not c.isspace():
                prev = c if not (c.isalnum() or c in "_$)]") else "x"
        if c == "\n":
            line += 1
        i += 1
    return result


def approach_perlang(src: str, lang: str) -> dict[int, str]:
    if lang == "python":
        return python_tokenize_ast(src)
    if lang == "js":
        return js_scan(src)
    return regex_hash_lang(
        src, heredocs=(lang == "shell"), multiline_quotes=(lang in ("shell", "toml"))
    )


def approach_naive(src: str, lang: str) -> dict[int, str]:
    if lang == "python":
        return python_tokenize_ast(src)
    result: dict[int, str] = {}
    pat = re.compile(r"(?:^|\s)(//.*|/\*.*|^\s*\*.*)" if lang == "js" else r"(?:^|\s)(#.*)")
    for n, line in enumerate(src.split("\n"), 1):
        m = pat.search(line)
        if m:
            mark(result, n, m.group(1))
        elif lang == "js" and n == 1 and line.startswith("#!"):
            mark(result, n, line)
    return result


BLOCK = re.compile(r"^(\s*)(?:- )?(run|script):\s*[|>][-+]?\s*$")


def approach_hybrid(src: str, lang: str, mask: bool = False) -> dict[int, str]:
    """Pygments, plus re-lexing YAML `run:` (Bash) / `script:` (JS) block scalars."""
    result = approach_pygments(src, lang)
    if lang != "yaml":
        return result
    lines = src.split("\n")
    i = 0
    while i < len(lines):
        m = BLOCK.match(lines[i])
        i += 1
        if not m:
            continue
        ind = len(m.group(1))
        start = i
        while i < len(lines) and (not lines[i].strip() or len(lines[i]) - len(lines[i].lstrip()) > ind):
            i += 1
        body = lines[start:i]
        pad = min((len(l) - len(l.lstrip()) for l in body if l.strip()), default=0)
        embedded = "\n".join(l[pad:] for l in body)
        if m.group(2) == "run":
            inner = approach_pygments(mask_heredocs(embedded) if mask else embedded, "shell")
        else:
            inner = approach_pygments(embedded, "js")
        for ln, kind in inner.items():
            result[start + ln] = kind
    return result


HEREDOC_OPEN = re.compile(r"<<(-?)\s*(['\"]?)\\?([A-Za-z_][A-Za-z0-9_]*)\2")


def mask_heredocs(src: str) -> str:
    """Blank heredoc bodies (keeping line count) so Pygments' heredoc rule,
    which ignores <<"EOF" and ends at the first substring match, can't misfire."""
    out: list[str] = []
    term: tuple[str, bool] | None = None
    for line in src.split("\n"):
        if term:
            word, strip = term
            if (line.lstrip("\t") if strip else line) == word:
                term = None
                out.append(line)
            else:
                out.append("")
            continue
        out.append(line)
        m = HEREDOC_OPEN.search(line.replace("<<<", "   "))
        if m:
            term = (m.group(3), m.group(1) == "-")
    return "\n".join(out)


def approach_recommended(src: str, lang: str) -> dict[int, str]:
    """tokenize/ast for Python; Pygments elsewhere, with heredoc masking for
    shell and YAML run:/script: block scalars re-lexed."""
    if lang == "python":
        return python_tokenize_ast(src)
    if lang == "shell":
        return approach_pygments(mask_heredocs(src), lang)
    return approach_hybrid(src, lang, mask=True)


APPROACHES = {
    "recommended": approach_recommended,
    "pygments": approach_pygments,
    "hybrid": approach_hybrid,
    "perlang": approach_perlang,
    "naive": approach_naive,
}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("roots", nargs="+", type=Path)
    ap.add_argument("--diff", action="store_true")
    ap.add_argument("--json", type=Path)
    ap.add_argument("--left", default="hybrid")
    ap.add_argument("--right", default="perlang")
    args = ap.parse_args()
    dump: dict = {}
    for root in args.roots:
        files = [(p, lang_of(p)) for p in tracked_files(root)]
        files = [(p, lang) for p, lang in files if lang]
        sources = {p: p.read_text(encoding="utf-8") for p, _ in files}
        per: dict[str, dict[str, dict[int, str]]] = {}
        print(f"\n## {root.name}: {len(files)} source files")
        for name, fn in APPROACHES.items():
            t0 = time.perf_counter()
            per[name] = {str(p.relative_to(root)): fn(sources[p], lang) for p, lang in files}
            dt = time.perf_counter() - t0
            tot = {"comment": 0, "docstring": 0, "exempt": 0}
            for res in per[name].values():
                for kind in res.values():
                    tot[kind] += 1
            print(f"{name:11s} comment={tot['comment']:4d} docstring={tot['docstring']:4d} "
                  f"exempt={tot['exempt']:3d} time={dt*1000:7.1f}ms")
        dump[root.name] = per
        if args.diff:
            for rel in sorted(per["perlang"]):
                a, b = per[args.left][rel], per[args.right][rel]
                for ln in sorted(set(a) | set(b)):
                    if a.get(ln) != b.get(ln):
                        print(f"  DIFF {rel}:{ln} {args.left}={a.get(ln)} {args.right}={b.get(ln)}")
    if args.json:
        args.json.write_text(json.dumps(dump, indent=1))


if __name__ == "__main__":
    sys.exit(main())
