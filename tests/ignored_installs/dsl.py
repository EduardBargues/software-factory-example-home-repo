import shutil
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
IGNORE_RULES_AND_LOCKS = ("*.gitignore", "*package-lock.json")


@dataclass
class Checkout:
    root: Path
    history: Path
    installs: list[str] = field(default_factory=list)
    unignored: list[str] = field(default_factory=list)

    def git(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [
                *("git", f"--git-dir={self.history}", f"--work-tree={self.root}"),
                *("-c", "core.excludesFile=/dev/null", *args),
            ],
            capture_output=True,
            text=True,
            check=False,
        )

    def listed(self, *patterns: str) -> list[str]:
        return self.git("ls-files", "--others", "--exclude-standard", *patterns).stdout.split()


class _Given:
    def the_home_repo(self, tmp_path: Path) -> Checkout:
        return self._checkout(REPO, tmp_path)

    def a_copy_of_the_home_repo_without_git(self, tmp_path: Path) -> Checkout:
        copy = tmp_path / "copy"
        for name in self._checkout(REPO, tmp_path / "original").listed(*IGNORE_RULES_AND_LOCKS):
            (copy / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(REPO / name, copy / name)
        return self._checkout(copy, tmp_path)

    def _checkout(self, root: Path, tmp_path: Path) -> Checkout:
        history = tmp_path / "history.git"
        subprocess.run(["git", "init", "--quiet", "--bare", str(history)], check=True)
        checkout = Checkout(root, history)
        locks = checkout.listed("*package-lock.json")
        checkout.installs = [str(Path(lock).parent / "node_modules") for lock in locks]
        return checkout


class _When:
    def git_is_asked_about_every_npm_install(self, checkout: Checkout) -> None:
        checkout.unignored = [
            folder
            for folder in checkout.installs
            if checkout.git(
                "check-ignore", "--quiet", "--no-index", f"{folder}/installed"
            ).returncode
        ]


class _Then:
    def the_checkout_stays_clean(self, checkout: Checkout) -> None:
        assert checkout.installs
        assert checkout.unignored == []


given = _Given()
when = _When()
then = _Then()
