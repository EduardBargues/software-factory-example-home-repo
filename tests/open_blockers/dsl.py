import json
import os
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / ".github" / "actions" / "open-blockers" / "check.sh"
REPO = "acme/app"
ISSUE = "7"
FAKE_GH = """#!/usr/bin/env python3
import json, os, sys
from pathlib import Path

root = Path(os.environ["FAKE_GH_ROOT"])
args = sys.argv[1:]
if args[0] == "api":
    path = next(arg for arg in args if arg.startswith("repos/")).split("?")[0]
    if path != os.environ["FAKE_GH_BLOCKERS_PATH"]:
        sys.exit(f"unexpected path: {path}")
    if (root / "lookup-error").exists():
        print('{"message":"Server Error","status":"502"}', end="")
        sys.exit((root / "lookup-error").read_text())
    pages = json.loads((root / "blockers.json").read_text())
    for page in pages if "--paginate" in args else pages[:1]:
        print(json.dumps(page), end="")
elif args[:2] == ["issue", "comment"]:
    if (root / "comment-error").exists():
        sys.exit((root / "comment-error").read_text())
    where = [args[2], args[args.index("--repo") + 1]]
    body = args[args.index("--body") + 1]
    with (root / "comments.jsonl").open("a") as log:
        log.write(json.dumps([*where, body]) + "\\n")
else:
    sys.exit(f"unexpected gh call: {args}")
"""


@dataclass
class Ticket:
    root: Path
    pages: list[list[dict[str, str | int]]] = field(default_factory=lambda: [[]])
    code: int = 0
    output: str = ""
    error: str = ""

    def comments(self) -> list[list[str]]:
        log = self.root / "comments.jsonl"
        return [json.loads(line) for line in log.read_text().splitlines()] if log.exists() else []


class _Given:
    def a_ticket(self, tmp_path: Path) -> Ticket:
        gh = tmp_path / "bin" / "gh"
        gh.parent.mkdir()
        gh.write_text(FAKE_GH, encoding="utf-8")
        gh.chmod(0o755)
        return Ticket(tmp_path)

    def it_will_be_blocked_by(
        self, ticket: Ticket, number: int, *, repo: str = REPO, state: str = "open"
    ) -> None:
        ticket.pages[-1].append(
            {
                "number": number,
                "state": state,
                "repository_url": f"https://api.github.com/repos/{repo}",
            }
        )

    def the_next_blockers_will_be_on_another_page(self, ticket: Ticket) -> None:
        ticket.pages.append([])

    def the_blockers_lookup_will_fail(self, ticket: Ticket, error: str) -> None:
        (ticket.root / "lookup-error").write_text(error, encoding="utf-8")

    def commenting_will_fail(self, ticket: Ticket, error: str) -> None:
        (ticket.root / "comment-error").write_text(error, encoding="utf-8")


class _When:
    def implement_is_requested(self, ticket: Ticket) -> None:
        (ticket.root / "blockers.json").write_text(json.dumps(ticket.pages), encoding="utf-8")
        done = subprocess.run(
            ["bash", str(SCRIPT), REPO, ISSUE],
            env={
                "PATH": f"{ticket.root / 'bin'}{os.pathsep}{os.environ['PATH']}",
                "FAKE_GH_ROOT": str(ticket.root),
                "FAKE_GH_BLOCKERS_PATH": f"repos/{REPO}/issues/{ISSUE}/dependencies/blocked_by",
            },
            capture_output=True,
            text=True,
            check=False,
        )
        ticket.code, ticket.output, ticket.error = done.returncode, done.stdout, done.stderr


class _Then:
    def it_was_refused_naming(self, ticket: Ticket, *blockers: str) -> None:
        assert (ticket.code, ticket.output, ticket.error) == (0, "proceed=false\n", "")
        [[issue, repo, body]] = ticket.comments()
        assert (issue, repo) == (ISSUE, REPO)
        named = [line.removeprefix("- ") for line in body.splitlines() if line.startswith("- ")]
        assert named == list(blockers)
        assert "`agent:implement`" in body

    def it_proceeded(self, ticket: Ticket) -> None:
        assert (ticket.code, ticket.output, ticket.error) == (0, "proceed=true\n", "")
        assert ticket.comments() == []

    def it_failed_with(self, ticket: Ticket, error: str) -> None:
        assert ticket.code != 0
        assert ticket.output == ""
        assert error in ticket.error
        assert ticket.comments() == []


given = _Given()
when = _When()
then = _Then()
