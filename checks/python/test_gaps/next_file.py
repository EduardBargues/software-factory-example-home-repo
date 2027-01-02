import json
from datetime import UTC, datetime
from pathlib import Path

from checks.python.mutation_run.interface import code_to_grade


def next_file(repo: Path, graded: Path) -> str | None:
    dates: dict[str, str] = (
        json.loads(graded.read_text(encoding="utf-8"))  # pragma: no mutate
        if graded.is_file()
        else {}
    )
    files = code_to_grade(repo)
    if not files:
        return None
    picked = min(files, key=lambda file: (dates.get(file, ""), file))
    dates = {file: dates[file] for file in files if file in dates}
    dates[picked] = datetime.now(UTC).isoformat()
    kept = json.dumps(dates, indent=2, sort_keys=True) + "\n"
    graded.write_text(kept, encoding="utf-8")  # pragma: no mutate
    return picked
