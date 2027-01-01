from dataclasses import dataclass


@dataclass(frozen=True, order=True)
class Comment:
    line: int
    text: str


class DetectionError(Exception):
    pass
