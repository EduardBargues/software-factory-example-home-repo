import json
import os
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / ".github" / "actions" / "rebase-prs" / "rebase.sh"
REPO = "acme/app"
FAKE_GH = """#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

root = Path(os.environ["FAKE_GH_ROOT"])
args = sys.argv[1:]
if args[0] == "api":
    path = next(arg for arg in args if arg.startswith("repos/"))
    if not path.startswith("repos/acme/app/pulls?state=open"):
        sys.exit(f"unexpected path: {path}")
    if (root / "lookup-error").exists():
        sys.exit((root / "lookup-error").read_text())
    pulls = json.loads((root / "pulls.json").read_text())
    pages = [pulls[start : start + 2] for start in range(0, len(pulls), 2)] or [[]]
    for page in pages if "--paginate" in args else pages[:1]:
        print(json.dumps(page), end="")
elif args[:2] == ["pr", "comment"]:
    where = [int(args[2]), args[args.index("--repo") + 1]]
    with (root / "comments.jsonl").open("a") as log:
        log.write(json.dumps([*where, args[args.index("--body") + 1]]) + "\\n")
else:
    sys.exit(f"unexpected gh call: {args}")
"""

type Json = str | int | dict[str, Json] | None


def pull(number: int, head: str, base: str, repo: str = REPO) -> dict[str, Json]:
    return {
        "number": number,
        "head": {"ref": head, "repo": {"full_name": repo}},
        "base": {"ref": base, "repo": {"full_name": REPO}},
        "stack": None,
    }


@dataclass
class Project:
    root: Path
    pulls: list[dict[str, Json]] = field(default_factory=list)
    before: dict[str, str] = field(default_factory=dict)
    runs: int = 0
    code: int = 0
    error: str = ""

    @property
    def env(self) -> dict[str, str]:
        return {
            "PATH": f"{self.root / 'bin'}{os.pathsep}{os.environ['PATH']}",
            "HOME": str(self.root),
            "GIT_CONFIG_NOSYSTEM": "1",
            "GIT_AUTHOR_NAME": "t",
            "GIT_AUTHOR_EMAIL": "t@example.com",
            "GIT_COMMITTER_NAME": "t",
            "GIT_COMMITTER_EMAIL": "t@example.com",
            "FAKE_GH_ROOT": str(self.root),
            "PUSH_URL": str(self.root / "remote.git"),
        }

    def git(self, *args: str, where: str = "author") -> str:
        done = subprocess.run(
            ["git", *args],
            cwd=self.root / where,
            env=self.env,
            capture_output=True,
            text=True,
            check=True,
        )
        return done.stdout.strip()

    def commit(self, branch: str, files: dict[str, str], *, start: str | None = None) -> None:
        self.git("fetch", "--quiet", "origin")
        self.git("checkout", "--quiet", "-B", branch, f"origin/{start or branch}")
        for name, text in files.items():
            (self.root / "author" / name).write_text(text, encoding="utf-8")
        self.git("add", "--all")
        self.git("commit", "--quiet", "-m", f"{branch}: {', '.join(files)}")
        self.git("push", "--quiet", "origin", branch)

    def branches(self) -> dict[str, str]:
        fields = "--format=%(refname:short) %(objectname)"
        listed = self.git("for-each-ref", fields, "refs/heads", where="remote.git")
        return dict(line.split(" ") for line in listed.splitlines())

    def comments(self) -> list[tuple[int, str, str]]:
        log = self.root / "comments.jsonl"
        if not log.exists():
            return []
        return [tuple(json.loads(line)) for line in log.read_text().splitlines()]


class _Given:
    def a_project(self, tmp_path: Path) -> Project:
        project = Project(tmp_path)
        gh = tmp_path / "bin" / "gh"
        gh.parent.mkdir()
        gh.write_text(FAKE_GH, encoding="utf-8")
        gh.chmod(0o755)
        for name in ("remote.git", "author"):
            (tmp_path / name).mkdir()
        project.git("init", "--quiet", "--bare", "-b", "main", where="remote.git")
        project.git("init", "--quiet", "-b", "main")
        project.git("remote", "add", "origin", str(tmp_path / "remote.git"))
        project.git("commit", "--quiet", "--allow-empty", "-m", "start")
        project.git("push", "--quiet", "origin", "main")
        return project

    def a_pr(self, project: Project, number: int, branch: str, files: dict[str, str]) -> None:
        project.commit(branch, files, start="main")
        project.pulls.insert(0, pull(number, branch, "main"))

    def a_pr_from_a_fork(self, project: Project, number: int) -> None:
        project.pulls.insert(0, pull(number, "main", "main", repo="someone/app"))

    def a_stack(self, project: Project, *prs: tuple[int, str, dict[str, str]]) -> None:
        base = "main"
        for position, (number, branch, files) in enumerate(prs, start=1):
            project.commit(branch, files, start=base)
            stacked = pull(number, branch, base)
            stacked["stack"] = {"number": 90, "position": position, "size": len(prs)}
            project.pulls.insert(0, stacked)
            base = branch

    def a_commit(self, project: Project, branch: str, files: dict[str, str]) -> None:
        project.commit(branch, files)

    def listing_prs_will_fail(self, project: Project, error: str) -> None:
        (project.root / "lookup-error").write_text(error, encoding="utf-8")

    def the_remote_will_refuse(self, project: Project, branch: str) -> None:
        hook = project.root / "remote.git" / "hooks" / "update"
        hook.write_text(f'#!/bin/sh\n[ "$1" != refs/heads/{branch} ]\n', encoding="utf-8")
        hook.chmod(0o755)


class _When:
    def the_rebase_runs(self, project: Project, *, labelled: int | None = None) -> None:
        (project.root / "pulls.json").write_text(json.dumps(project.pulls), encoding="utf-8")
        project.before = project.branches()
        project.runs += 1
        checkout = f"checkout-{project.runs}"
        project.git("clone", "--quiet", str(project.root / "remote.git"), f"../{checkout}")
        done = subprocess.run(
            ["bash", str(SCRIPT), REPO, *([str(labelled)] if labelled else [])],
            cwd=project.root / checkout,
            env=project.env,
            capture_output=True,
            text=True,
            check=False,
        )
        project.code, project.error = done.returncode, done.stderr


class _Then:
    def it_succeeded(self, project: Project) -> None:
        assert project.code == 0, project.error

    def it_failed_with(self, project: Project, error: str) -> None:
        assert project.code != 0
        assert error in project.error

    def branch_holds(self, project: Project, branch: str, *, on: str, commits: list[str]) -> None:
        tip = project.git("rev-parse", on, where="remote.git")
        assert project.git("merge-base", on, branch, where="remote.git") == tip
        log = project.git("log", "--reverse", "--format=%s", f"{on}..{branch}", where="remote.git")
        assert log.splitlines() == commits

    def branches_did_not_move(self, project: Project, *branches: str) -> None:
        now = project.branches()
        assert {name: now[name] for name in branches} == {
            name: project.before[name] for name in branches
        }

    def nothing_was_commented(self, project: Project) -> None:
        assert project.comments() == []

    def the_only_comment_is(self, project: Project, *, on: int, saying: list[str]) -> None:
        [(number, repo, body)] = project.comments()
        assert (number, repo) == (on, REPO)
        for text in saying:
            assert text in body


given = _Given()
when = _When()
then = _Then()
