import argparse
import json
import re
import tomllib
from typing import TypeGuard

from checks.python.check_brake_settings.brake_settings import PYPROJECT, Setting, brake_settings

COVERAGE_FLOOR = ("tool", "coverage", "report", "fail_under")
MAX_PERCENT = 100
BARE_KEY = re.compile(r"[A-Za-z0-9_-]+")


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
