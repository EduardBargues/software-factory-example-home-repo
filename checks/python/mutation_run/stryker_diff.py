from difflib import unified_diff

from checks.python.mutation_run.stryker_types import Position, StrykerMutant

JS_UNITS = "utf-16-le"  # pragma: no mutate


def mutant_diff(file: str, source: str, mutant: StrykerMutant) -> str:
    before, _ = _split(source, mutant["location"]["start"])
    _, after = _split(source, mutant["location"]["end"])
    broken = f"{before}{mutant['replacement']}{after}"
    return "\n".join(
        unified_diff(source.splitlines(), broken.splitlines(), file, file, lineterm="")
    )


def _split(source: str, position: Position) -> tuple[str, str]:
    lines = source.split("\n")
    index = position["line"] - 1
    line = lines[index].encode(JS_UNITS)
    column = (position["column"] - 1) * 2
    before = "\n".join([*lines[:index], line[:column].decode(JS_UNITS)])
    after = "\n".join([line[column:].decode(JS_UNITS), *lines[index + 1 :]])
    return before, after
