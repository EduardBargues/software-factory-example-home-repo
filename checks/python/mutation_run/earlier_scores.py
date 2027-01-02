from pathlib import Path
from subprocess import CalledProcessError

from checks.python.mutation_run.broken_copy import Lines, Mutant, Stopped
from checks.python.mutation_run.changed_lines import earlier_paths
from checks.python.mutation_run.earlier_repo import earlier_repo
from checks.python.mutation_run.engine_code import engine_code
from checks.python.mutation_run.file_scores import NoEarlierScore, Score, score_by_file
from checks.python.mutation_run.mutmut_copy import break_a_python_copy
from checks.python.mutation_run.repo_settings import repo_settings
from checks.python.mutation_run.stryker_copy import break_an_engine_copy, engine_packages
from checks.python.repo_python import python_of

ADDED = NoEarlierScore("the branch added it", "")
UNBREAKABLE = NoEarlierScore("nothing in it could be broken", "")
UNGRADED = NoEarlierScore("it wasn't graded before", "")
UNREADABLE = (OSError, ValueError, LookupError, TypeError, AttributeError)

Scores = dict[str, Score | NoEarlierScore]


def earlier_scores(repo: Path, base: str, files: list[str]) -> Scores:
    paths = earlier_paths(repo, base)
    earlier = {file: paths[file] for file in files if file in paths}
    scores: Scores = {}  # pragma: no mutate
    if earlier:
        try:
            with earlier_repo(repo, base) as earlier_root:
                scores = _grade(repo, earlier_root, list(earlier.values()))
        except CalledProcessError as error:
            failure = NoEarlierScore("the earlier code can't be checked out", error.stderr)
            scores = dict.fromkeys(earlier.values(), failure)
    return {file: scores[earlier[file]] if file in earlier else ADDED for file in files}


def _grade(repo: Path, earlier_root: Path, paths: list[str]) -> Scores:
    try:
        settings = repo_settings(earlier_root)
        engine_files = engine_code(earlier_root)
    except UNREADABLE as error:
        output = f"{type(error).__name__}: {error}"
        return dict.fromkeys(paths, NoEarlierScore("the earlier settings can't be read", output))
    python: Lines = {path: [] for path in paths if settings.counts(path)}
    engine: Lines = {path: [] for path in paths if path in engine_files}
    scores: Scores = dict.fromkeys(paths, UNGRADED)
    if python:
        broken = break_a_python_copy(
            earlier_root,
            python_of(repo),
            settings,
            python,  # pragma: no mutate
            "files",
        )
        scores |= _scores(list(python), broken)
    if engine:
        broken = break_an_engine_copy(
            earlier_root,
            engine_packages(repo),
            engine,
            "files",  # pragma: no mutate
        )
        scores |= _scores(list(engine), broken)
    return scores


def _scores(files: list[str], broken: list[Mutant] | Stopped) -> Scores:
    match broken:
        case Stopped(tool, output, by_the_tests):
            reason = (
                "the earlier tests fail" if by_the_tests else f"{tool} failed on the earlier code"
            )
            return dict.fromkeys(files, NoEarlierScore(reason, output))
        case mutants:
            return {**dict.fromkeys(files, UNBREAKABLE), **score_by_file(mutants)}
