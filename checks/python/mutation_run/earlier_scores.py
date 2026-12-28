from pathlib import Path
from tomllib import TOMLDecodeError

from checks.python.mutation_run.broken_copy import Lines, Mutant, Stopped
from checks.python.mutation_run.changed_lines import earlier_paths
from checks.python.mutation_run.earlier_repo import earlier_repo
from checks.python.mutation_run.file_scores import NoEarlierScore, Score, score_by_file
from checks.python.mutation_run.mutmut_copy import break_a_python_copy
from checks.python.mutation_run.repo_settings import repo_settings
from checks.python.mutation_run.stryker_copy import break_an_engine_copy
from checks.python.repo_python import python_of
from checks.typescript.engine_files import ENGINE

ADDED = NoEarlierScore("the branch added it", "")
UNBREAKABLE = NoEarlierScore("nothing in it could be broken", "")


def earlier_scores(repo: Path, base: str, files: list[str]) -> dict[str, Score | NoEarlierScore]:
    paths = earlier_paths(repo, base)
    earlier = {file: paths[file] for file in files if file in paths}
    python = [path for path in earlier.values() if path.endswith(".py")]
    engine = [path for path in earlier.values() if path.startswith(f"{ENGINE}/")]
    scores: dict[str, Score | NoEarlierScore] = {}
    if earlier:
        with earlier_repo(repo, base) as before:
            if python:
                scores |= _scores(python, _break_python(repo, before, python))
            if engine:
                packages = repo.resolve() / ENGINE / "node_modules"
                lines: Lines = {path: [] for path in engine}
                broken = break_an_engine_copy(before, packages, lines, "files")
                scores |= _scores(engine, broken)
    return {
        file: scores.get(earlier[file], UNBREAKABLE) if file in earlier else ADDED for file in files
    }


def _break_python(
    repo: Path, before: Path, files: list[str]
) -> list[Mutant] | Stopped | NoEarlierScore:
    try:
        settings = repo_settings(before)
    except (OSError, KeyError, TOMLDecodeError) as error:
        return NoEarlierScore(
            "the earlier settings can't be read", f"{type(error).__name__}: {error}"
        )
    lines: Lines = {file: [] for file in files}
    return break_a_python_copy(before, python_of(repo), settings, lines, "files")


def _scores(
    files: list[str], broken: list[Mutant] | Stopped | NoEarlierScore
) -> dict[str, Score | NoEarlierScore]:
    match broken:
        case NoEarlierScore():
            return dict.fromkeys(files, broken)
        case Stopped(tool, output, by_the_tests):
            reason = (
                "the earlier tests fail" if by_the_tests else f"{tool} failed on the earlier code"
            )
            return dict.fromkeys(files, NoEarlierScore(reason, output))
        case mutants:
            return {**score_by_file(mutants)}
