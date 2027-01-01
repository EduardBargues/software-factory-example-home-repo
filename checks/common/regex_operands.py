from collections.abc import Iterator

from pygments.token import Comment, Operator, String, is_token_subtype

from checks.common.lexed_tokens import tokens


def regex_operand_end(line: str, start: int) -> int:
    depth = 0
    quote = ""
    index = start
    while index < len(line):
        char = line[index]
        if quote:
            quote = "" if char == quote else quote
        elif char == "\\":
            index += 1
        elif char in "'\"":
            quote = char
        elif char == "(":
            depth += 1
        elif char == ")" and depth:
            depth -= 1
        elif char.isspace() and not depth:
            break
        index += 1
    return min(index, len(line))


def regex_operands(line: str) -> Iterator[tuple[int, int]]:
    offset = 0
    previous = ""
    for _, kind, value in tokens("shell", line):
        if previous == "=" and value == "~" and not is_token_subtype(kind, String):
            start = offset + 1
            while start < len(line) and line[start] in " \t":
                start += 1
            yield start + 1, regex_operand_end(line, start)
        is_code = not (is_token_subtype(kind, String) or is_token_subtype(kind, Comment))
        previous = value if is_code and is_token_subtype(kind, Operator) else ""
        offset += len(value)
