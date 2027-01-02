import subprocess
from pathlib import Path

LONGEST_SECONDS = 5 * 60


def run_quietly(command: list[str | Path], cwd: Path, env: dict[str, str] | None = None) -> None:
    subprocess.run(
        command,
        cwd=cwd,
        env=env,
        capture_output=True,
        check=False,  # pragma: no mutate
        timeout=LONGEST_SECONDS,  # pragma: no mutate
    )
