from pathlib import Path

import pytest

from tests.git_guardrails.dsl import given, then, when

DESTRUCTIVE = {
    "git reset --hard": "discards uncommitted work",
    "git reset --hard HEAD~1": "discards uncommitted work",
    "git clean -f": "untracked files",
    "git clean -xfd": "untracked files",
    "git clean --force": "untracked files",
    "git branch -D old": "unmerged",
    "git branch --delete --force old": "unmerged",
    "git checkout .": "every unstaged change",
    "git checkout HEAD -- .": "every unstaged change",
    "git restore .": "every unstaged change",
    "git restore --staged --worktree .": "every unstaged change",
    "git push --force": "force-push",
    "git push -fu origin feature": "force-push",
    "git push origin +feature": "force-push",
    "git push --mirror": "force-push",
}

DEFAULT_BRANCH_PUSHES = [
    "git push origin main",
    "git push origin HEAD:main",
    "git push origin feature:refs/heads/main",
    "git push --force-with-lease origin main",
    "git push origin --delete main",
    "git push --all",
    "git switch main && git push",
    "git push origin main 2>&1 | tail -3",
]

SAFE = [
    "git push",
    "git push -u origin HEAD 2>&1 | tail -3",
    "git push origin feature",
    "git push --force-with-lease",
    "git push --force-with-lease origin feature",
    "git push origin refs/tags/v1",
    "git push origin --delete old",
    "git reset --soft HEAD~1",
    "git reset HEAD file.txt",
    "git clean -nfd",
    "git branch -d old",
    "git checkout main",
    "git checkout -- file.txt",
    "git restore file.txt",
    "git restore --staged .",
    "git status && ls -f",
]

DISGUISED = [
    "cd . && git reset --hard",
    "git status; git reset --hard",
    "git status\ngit reset --hard",
    "git -C . -c core.pager=cat reset --hard",
    "GIT_PAGER=cat /usr/bin/git reset --hard",
    "git reset \\\n  --hard",
    "git 'reset' \"--hard\"",
    "bash -c 'git reset --hard'",
    "bash <<'EOF'\ngit reset --hard\nEOF",
    'echo "$(git reset --hard)"',
    "echo `git reset --hard`",
    "# don't worry\ngit reset --hard",
    "git ls-files | xargs git reset --hard",
]

MENTIONS = [
    "git commit -m 'never run git reset --hard'",
    'git commit -m "docs; git push --force is blocked"',
    "gh pr create --body 'Blocks `git reset --hard`'",
    "cat > notes.md <<'EOF'\ngit reset --hard\nEOF",
    "git commit -m \"$(cat <<'EOF'\nBlock it\n\ngit push --force\nEOF\n)\"",
    "ls # git reset --hard",
    "grep -rn 'git push --force' docs",
]


@pytest.mark.parametrize(("command", "why"), list(DESTRUCTIVE.items()))
def test_when_the_agent_runs_a_destructive_command_it_is_blocked_saying_why(
    tmp_path: Path, command: str, why: str
) -> None:
    checkout = given.a_checkout_on(tmp_path, "feature")
    when.the_agent_runs(checkout, command)
    then.it_was_blocked(checkout, saying=why)


@pytest.mark.parametrize("command", DEFAULT_BRANCH_PUSHES)
def test_when_the_agent_pushes_the_default_branch_it_is_blocked(
    tmp_path: Path, command: str
) -> None:
    checkout = given.a_checkout_on(tmp_path, "feature")
    when.the_agent_runs(checkout, command)
    then.it_was_blocked(checkout, saying="default branch")


@pytest.mark.parametrize("command", ["git push", "git push origin", "git push origin HEAD"])
def test_when_the_default_branch_is_checked_out_a_bare_push_is_blocked(
    tmp_path: Path, command: str
) -> None:
    checkout = given.a_checkout_on(tmp_path, "main")
    when.the_agent_runs(checkout, command)
    then.it_was_blocked(checkout, saying="default branch")


def test_when_the_default_branch_has_another_name_pushing_it_is_blocked(tmp_path: Path) -> None:
    checkout = given.a_checkout_on(tmp_path, "feature", default="trunk")
    when.the_agent_runs(checkout, "git push origin trunk")
    then.it_was_blocked(checkout, saying="default branch")


def test_when_the_pushed_branch_is_unknown_it_is_blocked_asking_for_a_name(tmp_path: Path) -> None:
    checkout = given.a_checkout_on(tmp_path, "feature")
    when.the_agent_runs(checkout, 'cd "$SOMEWHERE" && git push')
    then.it_was_blocked(checkout, saying="Name it")


@pytest.mark.parametrize("command", SAFE)
def test_when_the_agent_runs_a_safe_command_it_is_allowed(tmp_path: Path, command: str) -> None:
    checkout = given.a_checkout_on(tmp_path, "feature")
    when.the_agent_runs(checkout, command)
    then.it_was_allowed(checkout)


@pytest.mark.parametrize("create", ["git switch -c new origin/main", "git checkout -b new"])
def test_when_one_command_creates_a_branch_and_pushes_it_it_is_allowed(
    tmp_path: Path, create: str
) -> None:
    checkout = given.a_checkout_on(tmp_path, "main")
    when.the_agent_runs(checkout, f"{create} && git commit -m x && git push -u origin HEAD")
    then.it_was_allowed(checkout)


@pytest.mark.parametrize("command", DISGUISED)
def test_when_a_destructive_command_is_nested_it_is_still_blocked(
    tmp_path: Path, command: str
) -> None:
    checkout = given.a_checkout_on(tmp_path, "feature")
    when.the_agent_runs(checkout, command)
    then.it_was_blocked(checkout, saying="git reset --hard")


@pytest.mark.parametrize("command", MENTIONS)
def test_when_a_command_only_mentions_a_destructive_one_it_is_allowed(
    tmp_path: Path, command: str
) -> None:
    checkout = given.a_checkout_on(tmp_path, "feature")
    when.the_agent_runs(checkout, command)
    then.it_was_allowed(checkout)


def test_when_the_checked_out_branch_has_no_hook_script_commands_still_run(tmp_path: Path) -> None:
    checkout = given.a_checkout_on(tmp_path, "feature")
    when.the_agent_runs(checkout, "git status", project=tmp_path)
    then.it_was_allowed(checkout)
