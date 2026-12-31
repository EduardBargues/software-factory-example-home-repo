import os
import re
import subprocess
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

HUB = Path(__file__).resolve().parents[2]
SCRIPT = HUB / ".github" / "actions" / "protected-paths" / "check.sh"
INSTALL_ACTION = HUB / ".github" / "actions" / "install-protected-paths-hook"
HOME_REPO_MARK = SCRIPT.relative_to(HUB).as_posix()
BRAKES = "#!/usr/bin/env bash\nexec touch brakes-ran\n"
type HistoryShape = Literal["orphan", "orphan-merged"]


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

    def the_home_repo(self, tmp_path: Path, files: Mapping[str, str | None]) -> Repo:
        return self.a_repo(tmp_path, {HOME_REPO_MARK: "#!/usr/bin/env bash\n", **files})

    def the_pr_moves_the_home_repo_mark(self, repo: Repo, to: str | None) -> None:
        mark = repo.root / HOME_REPO_MARK
        text = mark.read_text(encoding="utf-8")
        repo.commit({HOME_REPO_MARK: None, **({to: text} if to is not None else {})})
        repo.commit({"src/later.py": "x = 1\n"})
        repo.base = repo.git("rev-parse", "HEAD")

    def _the_trunk_gives_way_to_an_orphan_without_the_mark(
        self, repo: Repo, *, keeping_it_as: str | None
    ) -> None:
        trunk = repo.git("branch", "--show-current")
        repo.git("checkout", "--quiet", "--orphan", "orphan")
        repo.commit({HOME_REPO_MARK: None})
        if keeping_it_as is not None:
            repo.git("update-ref", keeping_it_as, trunk)
        repo.git("branch", "--quiet", "-D", trunk)

    def the_pr_rewrites_its_history_without_the_mark(
        self, repo: Repo, shape: HistoryShape, *, trunk: str = "refs/remotes/origin/main"
    ) -> None:
        self._the_trunk_gives_way_to_an_orphan_without_the_mark(repo, keeping_it_as=trunk)
        if shape == "orphan-merged":
            repo.git(
                "merge", "--quiet", "--allow-unrelated-histories", "-s", "ours", "-m", "m", trunk
            )
        repo.base = repo.git("rev-parse", "HEAD")

    def the_agent_drops_every_ref_to_the_mark(self, repo: Repo) -> None:
        self._the_trunk_gives_way_to_an_orphan_without_the_mark(repo, keeping_it_as=None)

    def the_clone_has_only_the_pr_branch(self, repo: Repo) -> None:
        repo.git("update-ref", "-d", "refs/remotes/origin/main")

    def the_agent_breaks_a_ref(self, repo: Repo) -> None:
        (repo.root / ".git" / "refs" / "heads" / "broken").write_text("1" * 40 + "\n")

    def a_person_has_the_brakes(self, repo: Repo) -> None:
        hook = repo.root / ".git" / "hooks" / "pre-commit"
        hook.parent.mkdir(exist_ok=True)
        hook.write_text(BRAKES, encoding="utf-8")
        hook.chmod(0o755)

    def a_factory_run_has_the_brakes(self, repo: Repo) -> None:
        self.a_person_has_the_brakes(repo)
        action = (INSTALL_ACTION / "action.yml").read_text(encoding="utf-8")
        hub_dir = action.split("HUB_DIR: ")[1].splitlines()[0]
        command = action.split("run: '")[1].split("'")[0]
        env = {
            "PATH": os.environ["PATH"],
            "HOME": str(repo.root),
            "GIT_CONFIG_NOSYSTEM": "1",
            "HUB_DIR": hub_dir.replace("${{ github.action_path }}", str(INSTALL_ACTION)),
        }
        subprocess.run(["bash", "-c", command], cwd=repo.root, env=env, check=True)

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

    def a_replacement_ref_hides_the_last_commit(self, repo: Repo) -> None:
        stand_in = repo.git("commit-tree", f"{repo.base}^{{tree}}", "-p", repo.base, "-m", "x")
        repo.git("replace", "HEAD", stand_in)

    def a_graft_hides_the_last_commit(self, repo: Repo) -> None:
        stand_in = repo.git("commit-tree", "HEAD^{tree}", "-m", "x")
        grafts = repo.root / ".git" / "info" / "grafts"
        grafts.parent.mkdir(exist_ok=True)
        grafts.write_text(
            f"{repo.git('rev-parse', 'HEAD')} {stand_in}\n{repo.base} {stand_in}\n",
            encoding="utf-8",
        )


class _When:
    def a_commit_is_made(
        self, repo: Repo, files: Mapping[str, str | None], *, skipping_the_hook: bool = False
    ) -> None:
        repo.stage(files)
        self._commit(repo, *(["--no-verify"] if skipping_the_hook else []))

    def a_rename_is_committed(self, repo: Repo, old: str, new: str) -> None:
        repo.git("mv", old, new)
        self._commit(repo)

    def a_commit_is_made_behind_a_replacement_ref(
        self, repo: Repo, files: Mapping[str, str | None]
    ) -> None:
        repo.stage(files)
        stand_in = repo.git("commit-tree", repo.git("write-tree"), "-p", "HEAD", "-m", "x")
        repo.git("replace", "HEAD", stand_in)
        self._commit(repo)

    def a_commit_leaves_unstaged(
        self, repo: Repo, files: Mapping[str, str | None], unstaged: Mapping[str, str | None]
    ) -> None:
        repo.stage(files)
        for name, text in unstaged.items():
            if text is None:
                (repo.root / name).unlink()
            else:
                (repo.root / name).write_text(text, encoding="utf-8")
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
    def the_agent_starts_with_the_rule(self, workflow: str) -> None:
        text = (HUB / ".github" / "workflows" / workflow).read_text(encoding="utf-8")
        steps = ["pre-commit install", "install-protected-paths-hook@v0", "run-agent@v0"]
        places = [text.index(step) for step in steps]
        assert places == sorted(places)

    def every_checkout_has_the_whole_history(self, workflow: str) -> None:
        text = (HUB / ".github" / "workflows" / workflow).read_text(encoding="utf-8")
        checkouts = text.split("uses: actions/checkout@")[1:]
        assert checkouts
        setting = re.compile(r"^( +)with:\n(?:\1  .*\n)*?\1  fetch-depth: 0$", re.MULTILINE)
        assert all(setting.search(step.split("\n      - ")[0]) for step in checkouts)

    def the_commit_was_refused_naming(self, repo: Repo, *paths: str) -> None:
        assert repo.code != 0
        assert repo.git("rev-parse", "HEAD") == repo.base
        assert not (repo.root / "brakes-ran").exists()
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
