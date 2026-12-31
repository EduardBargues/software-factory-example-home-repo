from pathlib import Path


def fake(folder: Path, name: str, script: str) -> None:
    command = folder / name
    command.write_text(script, encoding="utf-8")
    command.chmod(0o755)
