import subprocess
from dataclasses import dataclass, field
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]


@dataclass
class Checkout:
    installs: list[str] = field(default_factory=list)
    unignored: list[str] = field(default_factory=list)


def _git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", "-C", str(REPO), "-c", "core.excludesFile=/dev/null", *args],
        capture_output=True,
        text=True,
        check=False,
    )


class _Given:
    def the_home_repo(self) -> Checkout:
        locks = _git("ls-files", "*package-lock.json").stdout.splitlines()
        return Checkout(installs=[str(Path(lock).parent / "node_modules") for lock in locks])


class _When:
    def git_is_asked_about_every_npm_install(self, checkout: Checkout) -> None:
        checkout.unignored = [
            folder
            for folder in checkout.installs
            if _git("check-ignore", "--quiet", "--no-index", f"{folder}/installed").returncode
        ]


class _Then:
    def the_checkout_stays_clean(self, checkout: Checkout) -> None:
        assert checkout.installs
        assert checkout.unignored == []


given = _Given()
when = _When()
then = _Then()
