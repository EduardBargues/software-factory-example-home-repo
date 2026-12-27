import tomllib
from dataclasses import dataclass
from fnmatch import fnmatch
from pathlib import Path


@dataclass(frozen=True)
class RepoSettings:
    packages: list[str]
    left_out_of_coverage: list[str]
    measures_coverage: bool

    def counts(self, file: str) -> bool:
        in_a_package = file.endswith(".py") and any(
            file.startswith(f"{package}/") for package in self.packages
        )
        return in_a_package and not any(fnmatch(file, out) for out in self.left_out_of_coverage)


def repo_settings(repo: Path) -> RepoSettings:
    tool = tomllib.loads((repo / "pyproject.toml").read_text(encoding="utf-8"))["tool"]
    return RepoSettings(
        packages=tool["hatch"]["build"]["targets"]["wheel"]["packages"],
        left_out_of_coverage=tool.get("coverage", {}).get("run", {}).get("omit", []),
        measures_coverage="--cov" in str(tool.get("pytest", {}).get("ini_options", {})),
    )
