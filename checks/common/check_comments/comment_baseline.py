import json
import os
from pathlib import Path

from checks.common.git_base import merge_base, text_at


def read_baseline(text: str) -> dict[str, int]:
    if not text.strip():
        return {}
    files = json.loads(text).get("files", {})
    counts = {str(path): int(count) for path, count in files.items()}
    return {path: count for path, count in counts.items() if count > 0}


def write_baseline(baseline: Path, counts: dict[str, int]) -> None:
    payload = {"files": dict(sorted(counts.items()))}
    baseline.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")


def base_ref() -> str:
    return os.environ.get("COMMENT_BASELINE_BASE") or merge_base()


def base_baseline(base: str, baseline: Path) -> dict[str, int] | None:
    text = text_at(base, baseline)
    return read_baseline(text) if text is not None else None


def raised_entries(
    current: dict[str, int], base: dict[str, int], moved: dict[str, str], base_name: str
) -> list[str]:
    raised = []
    for path, count in sorted(current.items()):
        allowed = base.get(path, base.get(moved.get(path, ""), 0))
        if count > allowed:
            raised.append(f"  {path}: baseline {count}, but {base_name} allows {allowed}")
    return raised


def baseline_changes(
    current: dict[str, int], tight: dict[str, int], moved: dict[str, str]
) -> list[str]:
    carried = {
        new: old
        for new, old in moved.items()
        if new in tight and new not in current and old in current and old not in tight
    }
    changes = [f"  moved {old} -> {new} ({tight[new]})" for new, old in sorted(carried.items())]
    touched = set(carried) | set(carried.values())
    for path in sorted(set(current) | set(tight)):
        if path not in touched and current.get(path, 0) != tight.get(path, 0):
            changes.append(f"  {path}: {current.get(path, 0)} -> {tight.get(path, 0)}")
    return changes
