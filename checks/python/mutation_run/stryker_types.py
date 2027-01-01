from typing import TypedDict


class Position(TypedDict):
    line: int
    column: int


class Location(TypedDict):
    start: Position
    end: Position


class LocatedMutant(TypedDict):
    mutatorName: str
    location: Location


class StrykerMutant(LocatedMutant):
    status: str
    replacement: str


class MutatedFile(TypedDict):
    source: str
    mutants: list[StrykerMutant]


class StrykerReport(TypedDict):
    files: dict[str, MutatedFile]


class ListedMutant(LocatedMutant):
    fileName: str
