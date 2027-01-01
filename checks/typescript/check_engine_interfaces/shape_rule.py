import posixpath
import re
from collections.abc import Iterator

from checks.typescript.check_engine_interfaces.import_rule import EngineCode
from checks.typescript.engine_code import EDGE, Token
from checks.typescript.engine_files import ENGINE, INTERFACE_FILE, counted_files

STRING = '"'
RE_EXPORT = re.compile(
    r"""(?:
        import\ (?:(?:type\ )?[\w$ ,*{}]+\ from\ )?"\ (?:with\ \{\ [\w$ ,:"]*\}\ )?
      | export\ (?:type\ )?\{\ [\w$ ,"]*\}\ (?:from\ "\ (?:with\ \{\ [\w$ ,:"]*\}\ )?)?
      | export\ (?:type\ )?\*\ (?:as\ [\w$"]+\ )?from\ "\ (?:with\ \{\ [\w$ ,:"]*\}\ )?
    )(?:;\ )?""",
    re.VERBOSE,
)


def first_logic(code: list[Token]) -> Token | None:
    tokens = [token for token in code if token is not EDGE]
    text = "".join(f"{STRING if token.is_string else token.text} " for token in tokens)
    position = 0
    while found := RE_EXPORT.match(text, position):
        position = found.end()
    index = text.count(" ", 0, position)
    return tokens[index] if index < len(tokens) else None


def check_shape(interface: str, files: EngineCode, composition_roots: list[str]) -> Iterator[str]:
    if logic := first_logic(files[interface]):
        yield (
            f"{ENGINE}/{interface}:{logic.line}: an interface file holds only imports and "
            "re-exports; move this to a file behind it"
        )
    folder = interface.removesuffix(INTERFACE_FILE)
    has_code = any(
        first_logic(files[name])
        for name in counted_files(files, composition_roots)
        if name.startswith(folder) and posixpath.basename(name) != INTERFACE_FILE
    )
    if not has_code:
        yield (
            f"{ENGINE}/{interface}:1: there is no code behind this interface file; a deep module "
            f"has at least one file with its logic in {ENGINE}/{folder}"
        )
