from pathlib import Path

from checks.python.mutation_run.broken_copy import Mutant
from checks.python.mutation_run.earlier_scores import earlier_scores
from checks.python.mutation_run.file_scores import FileScore, NoEarlierScore, score_by_file

UNCOMPARED = NoEarlierScore("the caller compares it", "")


def compared_scores(
    repo: Path, base: str, mutants: list[Mutant], compared: bool
) -> tuple[FileScore, ...]:
    now = score_by_file(mutants)
    before = earlier_scores(repo, base, list(now)) if compared else dict.fromkeys(now, UNCOMPARED)
    return tuple(FileScore(Path(file), now[file], before[file]) for file in sorted(now))
