import argparse
import json
import os
import re
import subprocess
import tomllib
from typing import TypeGuard

PYPROJECT = "pyproject.toml"
BRAKE_TOOLS = (
    "coverage",
    "importlinter",
    "mypy",
    "pytest",
    "ruff",
    "vulture",
)
COVERAGE_FLOOR = ("tool", "coverage", "report", "fail_under")
MAX_PERCENT = 100
TRUE_HISTORY = {"GIT_NO_REPLACE_OBJECTS": "1", "GIT_GRAFT_FILE": "/dev/null/no-grafts"}
BARE_KEY = re.compile(r"[A-Za-z0-9_-]+")

type Setting = tuple[str, ...]


def git(repo: str, *args: str) -> str:
    done = subprocess.run(
        ["git", "-C", repo, *args],
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ, **TRUE_HISTORY},
    )
    return done.stdout


def settings_under(prefix: Setting, value: object) -> dict[Setting, object]:
    if not isinstance(value, dict):
        return {prefix: value}
    return {
        setting: found
        for key, nested in value.items()
        for setting, found in settings_under((*prefix, str(key)), nested).items()
    }


def brake_settings(repo: str, commit: str) -> dict[Setting, object]:
    if not git(repo, "ls-tree", "--name-only", commit, "--", PYPROJECT):
        return {}
    tools = tomllib.loads(git(repo, "show", f"{commit}:{PYPROJECT}")).get("tool", {})
    return settings_under(("tool",), {name: tools[name] for name in BRAKE_TOOLS if name in tools})


def is_percentage(value: object) -> TypeGuard[int | float]:
    return (
        isinstance(value, int | float) and not isinstance(value, bool) and 0 <= value <= MAX_PERCENT
    )


def is_raised(before: object, after: object) -> bool:
    return is_percentage(before) and is_percentage(after) and after > before


def is_refused(
    setting: Setting, before: dict[Setting, object], after: dict[Setting, object]
) -> bool:
    if setting in before and setting in after and repr(before[setting]) == repr(after[setting]):
        return False
    return setting != COVERAGE_FLOOR or not is_raised(before.get(setting, 0), after.get(setting))


def shown(setting: Setting) -> str:
    return ".".join(key if BARE_KEY.fullmatch(key) else json.dumps(key) for key in setting)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="check-brake-settings")
    parser.add_argument("repo")
    parser.add_argument("base")
    parser.add_argument("head")
    args = parser.parse_args(argv)
    before = brake_settings(args.repo, args.base)
    try:
        after = brake_settings(args.repo, args.head)
    except tomllib.TOMLDecodeError:
        print(f"every setting: {PYPROJECT} is not valid TOML")
        return 1
    refused = [shown(setting) for setting in before | after if is_refused(setting, before, after)]
    for name in sorted(refused):
        print(name)
    return 1 if refused else 0
