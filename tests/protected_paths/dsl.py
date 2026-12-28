import os
import subprocess
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

HUB = Path(__file__).resolve().parents[2]
SCRIPT = HUB / ".github" / "actions" / "protected-paths" / "check.sh"
INSTALLER = HUB / "scripts" / "install-protected-paths-hook.sh"
BRAKES = "#!/usr/bin/env bash\ntouch brakes-ran\n"


@dataclass
class Repo:
    root: Path
    base: str = ""
    code: int = 0
    output: str = ""
    error: str = ""

    def git(self, *args: str) -> str:
        done = self.try_git(*args)
        done.check_returncode()
        return done.stdout.strip()

    def try_git(self, *args: str) -> subprocess.CompletedProcess[str]:
        env = {
            "PATH": os.environ["PATH"],
            "HOME": str(self.root),
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_AUTHOR_NAME": "t",
            "GIT_AUTHOR_EMAIL": "t@example.com",
            "GIT_COMMITTER_NAME": "t",
            "GIT_COMMITTER_EMAIL": "t@example.com",
        }
        return subprocess.run(
            ["git", *args], cwd=self.root, env=env, capture_output=True, text=True, check=False
        )

    def stage(self, files: Mapping[str, str | None]) -> None:
        for name, text in files.items():
            target = self.root / name
            if text is None:
                target.unlink()
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_text(text, encoding="utf-8")
        self.git("add", "--all")

    def commit(self, files: Mapping[str, str | None]) -> None:
        self.stage(files)
        self.git("commit", "--quiet", "--allow-empty", "-m", "change")


class _Given:
    def a_repo(self, tmp_path: Path, files: Mapping[str, str | None]) -> Repo:
        repo = Repo(tmp_path)
        repo.git("init", "--quiet")
        repo.commit({"README.md": "hi\n", **files})
        repo.base = repo.git("rev-parse", "HEAD")
        return repo

    def a_person_has_the_brakes(self, repo: Repo) -> None:
        hook = repo.root / ".git" / "hooks" / "pre-commit"
        hook.parent.mkdir(exist_ok=True)
        hook.write_text(BRAKES, encoding="utf-8")
        hook.chmod(0o755)

    def a_factory_run_has_the_brakes(self, repo: Repo) -> None:
        self.a_person_has_the_brakes(repo)
        subprocess.run(["bash", str(INSTALLER), ".git/hooks/pre-commit"], cwd=repo.root, check=True)

    def the_agent_will_commit(self, repo: Repo, files: dict[str, str | None]) -> None:
        repo.commit(files)

    def the_agent_will_rename(self, repo: Repo, old: str, new: str) -> None:
        repo.git("mv", old, new)
        repo.git("commit", "--quiet", "-m", "rename")

    def the_agent_will_merge_adding(self, repo: Repo, files: dict[str, str | None]) -> None:
        trunk = repo.git("branch", "--show-current")
        repo.git("checkout", "--quiet", "-b", "side")
        repo.commit({"src/side.py": "x = 1\n"})
        repo.git("checkout", "--quiet", trunk)
        repo.git("merge", "--quiet", "--no-ff", "--no-commit", "side")
        repo.commit(files)


class _When:
    def a_commit_is_made(
        self, repo: Repo, files: Mapping[str, str | None], *, skipping_the_hook: bool = False
    ) -> None:
        repo.stage(files)
        self._commit(repo, *(["--no-verify"] if skipping_the_hook else []))

    def a_rename_is_committed(self, repo: Repo, old: str, new: str) -> None:
        repo.git("mv", old, new)
        self._commit(repo)

    def _commit(self, repo: Repo, *flags: str) -> None:
        done = repo.try_git("commit", "--quiet", "-m", "change", *flags)
        repo.code, repo.output, repo.error = done.returncode, done.stdout, done.stderr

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
    def the_commit_was_refused_naming(self, repo: Repo, *paths: str) -> None:
        assert repo.code != 0
        assert repo.git("rev-parse", "HEAD") == repo.base
        named = [line[4:] for line in repo.error.splitlines() if line.startswith("  - ")]
        assert named == sorted(paths)
        assert "Leave each path as it is" in repo.error
        assert "report that a human has to make this change" in repo.error

    def the_commit_was_made_through_the_brakes(self, repo: Repo) -> None:
        assert repo.code == 0
        assert repo.git("rev-parse", "HEAD~1") == repo.base
        assert (repo.root / "brakes-ran").exists()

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
