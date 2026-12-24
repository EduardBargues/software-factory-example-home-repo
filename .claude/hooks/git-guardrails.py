import json
import os
import re
import subprocess
import sys
from collections.abc import Iterator
from dataclasses import dataclass
from fnmatch import fnmatch

WORD = r"""(?:'[^']*'|"(?:\\.|[^"\\])*"|\\.|[^\s;&|()<>`'"\\])+"""
TOKEN = re.compile(
    rf"""(?P<space>[ \t\r]+|\\\n)
    |(?P<comment>(?<![^\s;&|()])\#[^\n]*)
    |(?P<separator>[;&|()\n`]+)
    |(?P<redirect>\d*[<>]+(?:&[\d-]*)?[ \t]*(?:{WORD})?)
    |(?P<word>{WORD})
    |(?P<stray>.)""",
    re.VERBOSE | re.DOTALL,
)
PIECE = re.compile(r"""'([^']*)'|"((?:\\.|[^"\\])*)"|\\(.)|([^'"\\]+)""", re.DOTALL)
SUBSTITUTION = re.compile(r"\$\((.*)|`([^`]*)`", re.DOTALL)
HEREDOC = re.compile(
    r"(?<!<)<<-?[ \t]*(?P<quote>['\"]?)(?P<end>\w+)(?P=quote)(?P<rest>[^\n]*)\n"
    r"(?:.*?\n)??[ \t]*(?P=end)(?=[\n)]|$)",
    re.DOTALL,
)
SHELLS = {"bash", "sh", "zsh", "eval"}
VALUE_OPTIONS = {"-C", "-c", "--git-dir", "--work-tree", "--namespace"}
PUSH_VALUE_OPTIONS = {"-o", "--push-option", "--repo", "--receive-pack", "--exec"}
WHOLE_TREE = {".", "./", ":/", "*"}
USUAL_DEFAULTS = {"main", "master"}


@dataclass
class Session:
    directory: str
    branch: str = ""

    def ask_git(self, *args: str) -> str:
        try:
            done = subprocess.run(
                ["git", *args],
                cwd=self.directory,
                capture_output=True,
                text=True,
                check=False,
                timeout=3,
            )
        except (OSError, subprocess.TimeoutExpired):
            return ""
        return done.stdout.strip() if done.returncode == 0 else ""

    def current_branch(self) -> str:
        return self.branch or self.ask_git("symbolic-ref", "--short", "HEAD")

    def push_target(self) -> str:
        if self.branch:
            return self.branch
        tracked = self.ask_git("rev-parse", "--abbrev-ref", "@{push}")
        return tracked.partition("/")[2] or self.current_branch()

    def default_branches(self, remote: str) -> set[str]:
        head = self.ask_git("symbolic-ref", "--short", f"refs/remotes/{remote}/HEAD")
        return USUAL_DEFAULTS | ({head.removeprefix(f"{remote}/")} if head else set())

    def is_branch(self, name: str) -> bool:
        refs = (f"refs/heads/{name}", f"refs/remotes/origin/{name}")
        return any(self.ask_git("rev-parse", "--verify", "--quiet", ref) for ref in refs)


def without_heredocs(command: str) -> str:
    def replace(match: re.Match[str]) -> str:
        line = command[command.rfind("\n", 0, match.start()) + 1 : match.start()]
        if SHELLS & set(re.findall(r"\w+", line + match["rest"])):
            return match[0]
        return match["rest"]

    return HEREDOC.sub(replace, command)


def unquote(word: str) -> str:
    def piece(match: re.Match[str]) -> str:
        single, double, escaped, plain = match.groups()
        if double is not None:
            return re.sub(r'\\(["\\$`])', r"\1", double)
        return next((text for text in (single, escaped, plain) if text is not None), "")

    return PIECE.sub(piece, word)


def substitutions(word: str) -> Iterator[str]:
    for piece in PIECE.finditer(word):
        for found in SUBSTITUTION.finditer(piece[2] or ""):
            yield found[1] or found[2] or ""


def simple_commands(command: str) -> Iterator[list[str]]:
    words: list[str] = []
    for token in TOKEN.finditer(command):
        if token.lastgroup == "separator":
            yield words
            words = []
        if token.lastgroup in {"word", "redirect"}:
            for inner in substitutions(token[0]):
                yield from simple_commands(inner)
        if token.lastgroup == "word":
            words.append(unquote(token[0]))
    yield words


def has(args: list[str], short: str, *long: str) -> bool:
    options = args[: args.index("--")] if "--" in args else args
    return any(arg in long or re.match(rf"-[A-Za-z]*{short}", arg) for arg in options)


def operands(args: list[str], value_options: set[str] = frozenset()) -> list[str]:
    found: list[str] = []
    rest = iter(args)
    for arg in rest:
        if arg in value_options:
            next(rest, None)
        elif not arg.startswith("-"):
            found.append(arg)
    return found


def check_reset(args: list[str], _: Session) -> str:
    if any(arg.startswith("--ha") for arg in args):
        return "`git reset --hard` discards uncommitted work. Try `git reset --keep`."
    return ""


def check_clean(args: list[str], _: Session) -> str:
    if has(args, "f", "--force") and not has(args, "n", "--dry-run"):
        return "`git clean -f` deletes untracked files for good. Preview them with `git clean -n`."
    return ""


def check_branch(args: list[str], _: Session) -> str:
    forced_delete = has(args, "d", "--delete") and has(args, "f", "--force")
    if has(args, "D") or forced_delete:
        return "`git branch -D` deletes a branch even if it is unmerged. Use `git branch -d`."
    return ""


def check_checkout(args: list[str], session: Session) -> str:
    names = operands(args)
    if WHOLE_TREE & set(names):
        return "`git checkout .` discards every unstaged change. Name the files, or `git stash`."
    creates = has(args, "[bB]", "--orphan")
    if names and (creates or (len(names) == 1 and "--" not in args)):
        follow_switch(names[0], creates, session)
    return ""


def check_switch(args: list[str], session: Session) -> str:
    names = operands(args)
    if names:
        creates = has(args, "[cC]", "--create", "--force-create", "--orphan")
        follow_switch(names[0], creates, session)
    return ""


def follow_switch(name: str, creates: bool, session: Session) -> None:
    if creates or session.is_branch(name):
        session.branch = name


def check_restore(args: list[str], _: Session) -> str:
    only_unstages = has(args, "S", "--staged") and not has(args, "W", "--worktree")
    if WHOLE_TREE & set(operands(args)) and not only_unstages:
        return "`git restore .` discards every unstaged change. Name the files, or `git stash`."
    return ""


def destinations(refspecs: list[str], args: list[str], session: Session) -> list[str]:
    if {"--all", "--branches"} & set(args):
        return ["*"]
    if not refspecs:
        return [] if "--tags" in args else [session.push_target()]
    names: list[str] = []
    for refspec in refspecs:
        source, colon, target = refspec.partition(":")
        name = (target if colon else source).removeprefix("refs/heads/")
        if refspec == ":":
            name = "*"
        names.append(session.current_branch() if name in {"HEAD", "@"} else name)
    return names


def check_push(args: list[str], session: Session) -> str:
    remote, *refspecs = operands(args, PUSH_VALUE_OPTIONS) or ["origin"]
    if has(args, "f", "--force", "--mirror") or any(spec.startswith("+") for spec in refspecs):
        return (
            "a force-push can destroy commits on the remote. "
            "On your own feature branch, use `git push --force-with-lease`."
        )
    if has(args, "n", "--dry-run"):
        return ""
    defaults = session.default_branches(remote)
    for name in destinations(refspecs, args, session):
        if not name:
            return "can't tell which branch this pushes. Name it: `git push origin <branch>`."
        if any(fnmatch(default, name) for default in defaults):
            return "this pushes to the default branch. Push a feature branch and open a PR."
    return ""


CHECKS = {
    "reset": check_reset,
    "clean": check_clean,
    "branch": check_branch,
    "checkout": check_checkout,
    "switch": check_switch,
    "restore": check_restore,
    "push": check_push,
}


def check_git(words: list[str], session: Session) -> str:
    directory = session.directory
    rest = iter(words)
    for word in rest:
        if word in VALUE_OPTIONS:
            value = next(rest, "")
            if word == "-C":
                directory = os.path.join(directory, os.path.expanduser(value))
        elif not word.startswith("-"):
            check = CHECKS.get(word)
            if check is None:
                return ""
            if directory == session.directory:
                return check(list(rest), session)
            return check(list(rest), Session(directory))
    return ""


def check_words(words: list[str], session: Session) -> str:
    if words[:1] == ["cd"]:
        target = os.path.expanduser((operands(words[1:]) or ["~"])[0])
        session.directory = os.path.join(session.directory, target)
        session.branch = ""
        return ""
    names = [os.path.basename(word) for word in words]
    for index, name in enumerate(names):
        if name in SHELLS:
            return check_command(" ".join(words[index + 1 :]), session)
        if name == "git":
            return check_git(words[index + 1 :], session)
    return ""


def check_command(command: str, session: Session) -> str:
    for words in simple_commands(without_heredocs(command)):
        reason = check_words(words, session)
        if reason:
            return reason
    return ""


def main() -> int:
    event = json.load(sys.stdin)
    command = event.get("tool_input", {}).get("command", "")
    reason = check_command(command, Session(event.get("cwd") or os.getcwd()))
    if not reason:
        return 0
    sys.stderr.write(
        f"Blocked by git-guardrails, nothing ran: {reason} "
        "If it is really needed, ask the user to run it themselves.\n"
    )
    return 2


if __name__ == "__main__":
    sys.exit(main())
