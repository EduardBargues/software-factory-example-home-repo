from collections.abc import Iterator

from checks.common.lexed_tokens import tokens


def regex_operand_end(line: str, start: int) -> int:
    depth = 0
    quote = ""  # pragma: no mutate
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
    previous = ""  # pragma: no mutate
    for _, _, value in tokens("shell", line):
        if previous == "=" and value == "~":
            start = offset + 1
            while start < len(line) and line[start].isspace():
                start += 1
            yield start + 1, regex_operand_end(line, start)
        previous = value
        offset += len(value)
