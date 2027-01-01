from checks.common.git_base import git


def renames(base: str) -> dict[str, str]:
    fields = git("diff", "--cached", "-M", "--name-status", "-z", base).stdout.split("\0")
    moved: dict[str, str] = {}
    index = 0
    while index < len(fields) and fields[index]:
        status = fields[index]
        if status.startswith(("R", "C")):
            moved[fields[index + 2]] = fields[index + 1]
            index += 3
        else:
            index += 2
    return moved


def added_lines(base: str, path: str) -> set[int]:
    lines: set[int] = set()
    for line in git("diff", "--cached", "-U0", base, "--", path).stdout.splitlines():
        if line.startswith("@@"):
            span = line.split("+", 1)[1].split(" ", 1)[0]
            start, _, count = span.partition(",")
            lines.update(range(int(start), int(start) + int(count or "1")))
    return lines
