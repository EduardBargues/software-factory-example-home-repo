import re

from pygments.token import Comment, String, is_token_subtype

from checks.common.lexed_tokens import Found, lexed, tokens
from checks.common.regex_operands import regex_operands

HEREDOC_OPENER = re.compile(r"(?<!<)<<(-?)[ \t]*(['\"]?)\\?([A-Za-z_][A-Za-z0-9_]*)\2")


def heredoc_openers(line: str) -> list[re.Match[str]]:
    candidates = list(HEREDOC_OPENER.finditer(line))
    if not candidates:
        return []
    code: set[int] = set()
    offset = 0  # pragma: no mutate
    for _, kind, value in tokens("shell", line):
        in_text = is_token_subtype(kind, String) or is_token_subtype(kind, Comment)
        if not in_text or value.startswith("<<"):
            code.update(range(offset, offset + len(value)))
        offset += len(value)
    return [match for match in candidates if match.start() in code]


def mask_heredocs(source: str) -> str:
    masked: list[str] = []
    pending: list[tuple[str, bool]] = []  # pragma: no mutate
    for line in source.split("\n"):
        if pending:
            word, strip_tabs = pending[0]
            if (line.lstrip("\t") if strip_tabs else line) == word:
                pending.pop(0)
                masked.append(line)
            else:
                masked.append("")  # pragma: no mutate
            continue
        openers = heredoc_openers(line)
        code = line
        for match in reversed(openers):
            blank = " " * len(match[0])  # pragma: no mutate
            code = code[: match.start()] + blank + code[match.end() :]
        pending = [(match[3], match[1] == "-") for match in openers]
        masked.append(code)
    return "\n".join(masked)


def mask_regex_operands(source: str) -> str:
    masked: list[str] = []
    for line in source.split("\n"):  # pragma: no mutate
        code = line
        for start, end in regex_operands(line) if "=~" in line else []:  # pragma: no mutate
            operand = code[start:end].replace("#", "_")  # pragma: no mutate
            code = code[:start] + operand + code[end:]
        masked.append(code)
    return "\n".join(masked)


def shell(source: str) -> list[Found]:
    return lexed("shell", mask_regex_operands(mask_heredocs(source)))
