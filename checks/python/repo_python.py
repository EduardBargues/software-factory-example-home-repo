import sys
from pathlib import Path


def python_of(repo: Path) -> Path:
    own = repo.resolve() / ".venv" / "bin" / "python"
    return own if own.exists() else Path(sys.executable)
