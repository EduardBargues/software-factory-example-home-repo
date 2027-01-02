import shutil
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
IGNORE_RULES_AND_LOCKS = ("*.gitignore", "*package-lock.json")


@dataclass
class Checkout:
    root: Path
    git_dir: Path
    installs: list[str] = field(default_factory=list)
    unignored: list[str] = field(default_factory=list)

    def git(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [
                *("git", f"--git-dir={self.git_dir}", f"--work-tree={self.root}"),
                *("-c", "core.excludesFile=/dev/null", *args),
            ],
            capture_output=True,
            text=True,
            check=False,
        )

    def listed(self, *patterns: str) -> list[str]:
        listed = self.git("ls-files", "-z", "--others", "--exclude-standard", *patterns).stdout
        return list(filter(None, listed.split("\0")))


class _Given:
    def the_home_repo(self, tmp_path: Path) -> Checkout:
        return self._checkout(REPO, tmp_path)

    def a_copy_of_the_home_repo_without_git(self, tmp_path: Path) -> Checkout:
        copy = tmp_path / "copy"
        for name in self._checkout(REPO, tmp_path / "original").listed(*IGNORE_RULES_AND_LOCKS):
            (copy / name).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(REPO / name, copy / name)
        return self._checkout(copy, tmp_path)

    def every_npm_install_is_a_link(self, checkout: Checkout, tmp_path: Path) -> None:
        for install in checkout.installs:
            (checkout.root / install).symlink_to(tmp_path / "packages_elsewhere")

    def _checkout(self, root: Path, tmp_path: Path) -> Checkout:
        git_dir = tmp_path / "git_dir"
        subprocess.run(["git", "init", "--quiet", "--bare", str(git_dir)], check=True)
        checkout = Checkout(root, git_dir)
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

    def git_is_asked_about_every_npm_install_link(self, checkout: Checkout) -> None:
        checkout.unignored = [
            link
            for link in checkout.installs
            if checkout.git("check-ignore", "--quiet", "--no-index", link).returncode
        ]


class _Then:
    def the_checkout_stays_clean(self, checkout: Checkout) -> None:
        assert checkout.installs
        assert checkout.unignored == []


given = _Given()
when = _When()
then = _Then()
