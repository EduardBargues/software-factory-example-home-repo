import subprocess
import sys
from pathlib import Path


def python_of(repo: Path) -> Path:
    own = repo.resolve() / ".venv" / "bin" / "python"
    return own if own.exists() else Path(sys.executable)


def run_module(
    repo: Path, module: str, *args: str, seconds: int | None = None
) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [str(python_of(repo)), "-m", module, *args],
        cwd=repo,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        encoding="utf-8",  # pragma: no mutate
        check=False,  # pragma: no mutate
        timeout=seconds,  # pragma: no mutate
    )
