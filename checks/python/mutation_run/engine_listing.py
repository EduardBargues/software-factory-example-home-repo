import json
import subprocess
from pathlib import Path

from checks.python.mutation_run.broken_copy import Lines, Stopped
from checks.python.mutation_run.stryker_report import breaks_a_change, changed_in
from checks.python.mutation_run.stryker_types import ListedMutant
from checks.typescript.engine_files import ENGINE

MUTANT_LISTER = Path(__file__).with_name("list_mutants.mjs")


def new_mutants(engine: Path, packages: Path, lines: Lines) -> list[ListedMutant] | Stopped:
    names = [Path(file).relative_to(ENGINE).as_posix() for file in lines]
    listing = subprocess.run(
        ["node", str(MUTANT_LISTER), str(packages), *names],
        cwd=engine,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",  # pragma: no mutate
        check=False,  # pragma: no mutate
    )
    if listing.returncode != 0:
        return Stopped(
            "StrykerJS",
            listing.stdout,
            by_the_tests=False,  # pragma: no mutate
        )
    listed: list[ListedMutant] = json.loads(listing.stdout)
    return [
        mutant
        for mutant in listed
        if breaks_a_change(mutant, changed_in(lines, mutant["fileName"]))
    ]


def mutate_range(mutant: ListedMutant) -> str:
    start, end = mutant["location"]["start"], mutant["location"]["end"]
    return (
        f"{mutant['fileName']}:{start['line']}:{start['column'] - 1}"  # pragma: no mutate
        f"-{end['line']}:{end['column'] - 1}"  # pragma: no mutate
    )
