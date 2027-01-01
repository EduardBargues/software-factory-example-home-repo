import re
from dataclasses import dataclass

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
