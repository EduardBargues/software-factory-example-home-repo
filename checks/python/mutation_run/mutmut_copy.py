import json
import shutil
import subprocess
import sys
from dataclasses import dataclass
from importlib.util import find_spec
from pathlib import Path
from tempfile import TemporaryDirectory

from checks.common.git_base import git
from checks.python.mutation_run.repo_settings import RepoSettings

DRIVER = Path(__file__).with_name("mutmut_driver.py")
START_DRIVER = (
    "import runpy, sys; sys.path.append(sys.argv.pop(1)); "
    "sys.argv.pop(0); runpy.run_path(sys.argv[0], run_name='__main__')"
)
TESTS_FAILED = ("failed to collect stats", "Failed to run clean test")
NO_TEST_RUNS_A_MUTANT = "could not find any test case for any mutant"


@dataclass(frozen=True)
class Mutant:
    file: str
    line: int
    status: str
    diff: str


@dataclass(frozen=True)
class Stopped:
    output: str
    by_the_tests: bool


def break_a_copy(
    repo: Path, settings: RepoSettings, lines: dict[str, list[int]] | None
) -> list[Mutant] | Stopped:
    with TemporaryDirectory(prefix="mutation-run-") as scratch:
        copy = Path(scratch).resolve() / "repo"
        wanted = copy.with_name("wanted.json")
        report = copy.with_name("report.json")
        _copy_working_files(repo, copy)
        _configure_mutmut(copy, settings, lines)
        wanted.write_text(json.dumps(lines), encoding="utf-8")
        run = subprocess.run(
            [
                *(str(_python_of(repo)), "-P", "-c", START_DRIVER, _own_packages()),
                *(str(DRIVER), str(wanted), str(report)),
            ],
            cwd=copy,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            encoding="utf-8",
            check=False,
        )
        if run.returncode != 0 and NO_TEST_RUNS_A_MUTANT not in run.stdout:
            failed = any(message in run.stdout for message in TESTS_FAILED)
            return Stopped(run.stdout, by_the_tests=failed)
        return [Mutant(**entry) for entry in json.loads(report.read_text(encoding="utf-8"))]


def _copy_working_files(repo: Path, copy: Path) -> None:
    listed = git("ls-files", "-z", "--cached", "--others", "--exclude-standard", cwd=repo).stdout
    for name in filter(None, listed.split("\0")):
        source = repo / name
        if source.is_symlink() or source.is_file():
            target = copy / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, target, follow_symlinks=False)


def _configure_mutmut(
    copy: Path, settings: RepoSettings, lines: dict[str, list[int]] | None
) -> None:
    options = {
        "source_paths": settings.packages,
        "also_copy": sorted(entry.name for entry in copy.iterdir()),
        "only_mutate": sorted(lines or []),
        "do_not_mutate": settings.left_out_of_coverage,
        "pytest_add_cli_args": ["--no-cov"] if settings.measures_coverage else [],
    }
    with (copy / "pyproject.toml").open("a", encoding="utf-8") as pyproject:
        pyproject.write("\n[tool.mutmut]\n")
        pyproject.writelines(f"{key} = {json.dumps(value)}\n" for key, value in options.items())


def _python_of(repo: Path) -> Path:
    own = repo.resolve() / ".venv" / "bin" / "python"
    return own if own.exists() else Path(sys.executable)


def _own_packages() -> str:
    mutmut = find_spec("mutmut")
    if mutmut is None or mutmut.origin is None:
        raise ModuleNotFoundError("mutmut")
    return str(Path(mutmut.origin).parents[1])
