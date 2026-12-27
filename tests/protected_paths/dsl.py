import os
import subprocess
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

SCRIPT = (
    Path(__file__).resolve().parents[2] / ".github" / "actions" / "protected-paths" / "check.sh"
)


@dataclass
class Repo:
    root: Path
    base: str = ""
    code: int = 0
    output: str = ""
    error: str = ""

    def git(self, *args: str) -> str:
        env = {
            "PATH": os.environ["PATH"],
            "HOME": str(self.root),
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_AUTHOR_NAME": "t",
            "GIT_AUTHOR_EMAIL": "t@example.com",
            "GIT_COMMITTER_NAME": "t",
            "GIT_COMMITTER_EMAIL": "t@example.com",
        }
        done = subprocess.run(
            ["git", *args], cwd=self.root, env=env, capture_output=True, text=True, check=True
        )
        return done.stdout.strip()

    def commit(self, files: Mapping[str, str | None]) -> None:
        for name, text in files.items():
            target = self.root / name
            if text is None:
                target.unlink()
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(text, encoding="utf-8")
        self.git("add", "--all")
        self.git("commit", "--quiet", "--allow-empty", "-m", "change")


class _Given:
    def a_repo(self, tmp_path: Path, files: Mapping[str, str | None]) -> Repo:
        repo = Repo(tmp_path)
        repo.git("init", "--quiet")
        repo.commit({"README.md": "hi\n", **files})
        repo.base = repo.git("rev-parse", "HEAD")
        return repo

    def the_agent_will_commit(self, repo: Repo, files: dict[str, str | None]) -> None:
        repo.commit(files)

    def the_agent_will_rename(self, repo: Repo, old: str, new: str) -> None:
        repo.git("mv", old, new)
        repo.git("commit", "--quiet", "-m", "rename")

    def the_agent_will_merge_adding(self, repo: Repo, files: dict[str, str | None]) -> None:
        trunk = repo.git("branch", "--show-current")
        repo.git("checkout", "--quiet", "-b", "side")
        repo.commit(
            {
                "src/side.py": "x = 1\
"
            }
        )
        repo.git("checkout", "--quiet", trunk)
        repo.git("merge", "--quiet", "--no-ff", "--no-commit", "side")
        repo.commit(files)


class _When:
    def the_check_runs(self, repo: Repo, *, cwd: str = "") -> None:
        done = subprocess.run(
            ["bash", str(SCRIPT), repo.base],
            cwd=repo.root / cwd,
            env={"PATH": os.environ["PATH"], "HOME": str(repo.root)},
            capture_output=True,
            text=True,
            check=False,
        )
        repo.code, repo.output, repo.error = done.returncode, done.stdout, done.stderr


class _Then:
    def it_passed(self, repo: Repo) -> None:
        assert (repo.code, repo.output, repo.error) == (0, "", "")

    def it_failed_naming(self, repo: Repo, *paths: str) -> None:
        assert repo.code == 1
        assert repo.output.splitlines() == sorted(paths)
        assert "protected paths" in repo.error
        assert all(path in repo.error for path in paths)


given = _Given()
when = _When()
then = _Then()
