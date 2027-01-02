import os
import subprocess
import tomllib

PYPROJECT = "pyproject.toml"
BRAKE_TOOLS = (
    "coverage",
    "importlinter",
    "mypy",
    "pytest",
    "ruff",
    "vulture",
)
TRUE_HISTORY = {"GIT_NO_REPLACE_OBJECTS": "1", "GIT_GRAFT_FILE": "/dev/null/no-grafts"}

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
    if not git(repo, "ls-tree", "--name-only", commit, "--", PYPROJECT):  # pragma: no mutate
        return {}
    tools = tomllib.loads(git(repo, "show", f"{commit}:{PYPROJECT}")).get("tool", {})
    return settings_under(("tool",), {name: tools[name] for name in BRAKE_TOOLS if name in tools})
