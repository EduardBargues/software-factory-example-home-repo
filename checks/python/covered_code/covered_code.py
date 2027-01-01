from pathlib import Path
from tempfile import TemporaryDirectory

from checks.common.git_base import git, known_commit
from checks.python.covered_code.engine_ran import engine_ran
from checks.python.covered_code.python_ran import python_ran, run_target_for
from checks.python.mutation_run.interface import code_to_grade, earlier_repo
from checks.python.repo_python import python_of
from checks.typescript.engine_files import ENGINE, TEST_CODE

CHANGED_BEFORE = ("diff", "--name-only", "-z", "--no-renames", "--relative", "--diff-filter=MD")


def covered_code(repo: Path, base: str) -> list[str]:
    commit = known_commit(base, repo)
    if commit is None:
        return []
    listed = git(*CHANGED_BEFORE, commit, cwd=repo).stdout.split("\0")
    changed = [Path(file) for file in listed if _is_python_test(file)]
    engine = [Path(file).relative_to(ENGINE) for file in listed if _is_engine_test(file)]
    if not changed and not engine:
        return []
    with earlier_repo(repo, commit) as earlier, TemporaryDirectory() as scratch:
        tests = sorted({run_target_for(earlier, test) for test in changed})
        ran = python_ran(python_of(repo), earlier, tests, Path(scratch)) if tests else set()
        ran |= engine_ran(repo, earlier / ENGINE, engine, Path(scratch)) if engine else set()
    return sorted(ran & set(code_to_grade(repo)))


def _is_python_test(file: str) -> bool:
    return file.endswith(".py") and "tests" in Path(file).parts


def _is_engine_test(file: str) -> bool:
    inside = Path(file).is_relative_to(ENGINE)
    return inside and bool(TEST_CODE.search(Path(file).relative_to(ENGINE).as_posix()))
