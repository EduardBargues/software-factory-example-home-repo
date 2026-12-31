from pathlib import Path

import pytest

from tests.protected_paths.dsl import HOME_REPO_MARK, HistoryShape, given, then, when

PROTECTED = {
    ".github/workflows/ci.yml": "x\n",
    ".pre-commit-config.yaml": "repos: []\n",
    ".config/pip/pip.conf": "[global]\n",
    "CODING_STANDARDS.md": "# rules\n",
    ".coveragerc": "[report]\n",
    ".coveragerc.toml": "[tool.coverage.report]\n",
    ".gitleaks.toml": "[extend]\n",
    ".gitleaksignore": "x\n",
    ".importlinter": "[importlinter]\n",
    ".mypy.ini": "[mypy]\n",
    "mypy.ini": "[mypy]\n",
    ".pytest.ini": "[pytest]\n",
    "pytest.ini": "[pytest]\n",
    ".pytest.toml": "[pytest]\n",
    "pytest.toml": "[pytest]\n",
    "setup.cfg": "[mypy]\n",
    "tox.ini": "[pytest]\n",
    "zizmor.yml": "rules: {}\n",
    "zizmor.yaml": "rules: {}\n",
    ".ruff.toml": "[lint]\n",
    "ruff.toml": "[lint]\n",
    "src/pkg/.ruff.toml": "[lint]\n",
    "src/pkg/ruff.toml": "[lint]\n",
    ".shellcheckrc": "disable=all\n",
    "shellcheckrc": "disable=all\n",
    "scripts/.shellcheckrc": "disable=all\n",
    "scripts/shellcheckrc": "disable=all\n",
    ".gitattributes": "*.py -diff\n",
    "src/.gitattributes": "*.py -diff\n",
    "src/pyproject.toml": "[tool.ruff]\n",
    "src/pkg/pyproject.toml": "[tool.ruff]\n",
}

TRUSTED_BY_CHILDREN = {
    "sandcastle/run.ts": "x\n",
    "checks/common/check.py": "x = 1\n",
    "scripts/hook.sh": "x\n",
    "prompts/python/review.prompt.md": "x\n",
    ".claude/skills/review/SKILL.md": "x\n",
}


@pytest.mark.parametrize("path", list(PROTECTED))
def test_when_the_agent_adds_a_protected_path_it_fails_naming_it(tmp_path: Path, path: str) -> None:
    repo = given.a_repo(tmp_path, {})
    given.the_agent_will_commit(repo, {path: PROTECTED[path]})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, path)


@pytest.mark.parametrize("path", list(PROTECTED))
def test_when_the_agent_edits_a_protected_path_it_fails(tmp_path: Path, path: str) -> None:
    repo = given.a_repo(tmp_path, PROTECTED)
    given.the_agent_will_commit(repo, {path: "changed\n"})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, path)


def test_when_the_agent_deletes_a_protected_path_it_fails(tmp_path: Path) -> None:
    repo = given.a_repo(tmp_path, PROTECTED)
    given.the_agent_will_commit(repo, {"CODING_STANDARDS.md": None})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, "CODING_STANDARDS.md")


def test_when_the_agent_renames_a_protected_path_away_it_fails(tmp_path: Path) -> None:
    repo = given.a_repo(tmp_path, PROTECTED)
    given.the_agent_will_rename(repo, ".config/pip/pip.conf", "pip.conf")
    when.the_check_runs(repo)
    then.it_failed_naming(repo, ".config/pip/pip.conf")


def test_when_a_later_commit_reverts_a_protected_change_it_still_fails(tmp_path: Path) -> None:
    repo = given.a_repo(tmp_path, PROTECTED)
    given.the_agent_will_commit(repo, {".pre-commit-config.yaml": "repos: [evil]\n"})
    given.the_agent_will_commit(repo, {".pre-commit-config.yaml": "repos: []\n"})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, ".pre-commit-config.yaml")


def test_when_the_agent_adds_a_protected_path_in_a_merge_commit_it_fails(tmp_path: Path) -> None:
    repo = given.a_repo(tmp_path, {})
    given.the_agent_will_merge_adding(repo, {"ruff.toml": "[lint]\n"})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, "ruff.toml")


def test_when_the_agent_merges_only_app_code_it_passes(tmp_path: Path) -> None:
    repo = given.a_repo(tmp_path, {})
    given.the_agent_will_merge_adding(repo, {"src/app.py": "x = 1\n"})
    when.the_check_runs(repo)
    then.it_passed(repo)


def test_when_the_agent_touches_several_protected_paths_it_names_them_all(tmp_path: Path) -> None:
    repo = given.a_repo(tmp_path, PROTECTED)
    given.the_agent_will_commit(repo, {"CODING_STANDARDS.md": "x\n", "src/app.py": "x = 1\n"})
    given.the_agent_will_commit(repo, {".github/workflows/ci.yml": "y\n"})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, ".github/workflows/ci.yml", "CODING_STANDARDS.md")


def test_when_the_agent_touches_only_app_code_it_passes(tmp_path: Path) -> None:
    repo = given.a_repo(tmp_path, PROTECTED)
    given.the_agent_will_commit(repo, {"src/app.py": "x = 1\n", "tests/test_app.py": "y = 2\n"})
    when.the_check_runs(repo)
    then.it_passed(repo)


def test_when_lookalike_paths_change_it_passes(tmp_path: Path) -> None:
    repo = given.a_repo(tmp_path, {})
    given.the_agent_will_commit(
        repo,
        {
            "docs/CODING_STANDARDS.md": "x\n",
            "src/.config/x.toml": "x\n",
            ".github-notes.md": "x\n",
            "docs/.pre-commit-config.yaml": "x\n",
            "src/mypy.ini": "x\n",
            "tests/pytest.ini": "x\n",
            "src/my-ruff.toml": "x\n",
            "pyproject.toml": "[project]\n",
        },
    )
    when.the_check_runs(repo)
    then.it_passed(repo)


def test_when_run_from_a_subdirectory_it_still_checks_the_repo_root(tmp_path: Path) -> None:
    repo = given.a_repo(tmp_path, {"src/app.py": "x = 1\n"})
    given.the_agent_will_commit(repo, {".github/workflows/ci.yml": "x\n"})
    when.the_check_runs(repo, cwd="src")
    then.it_failed_naming(repo, ".github/workflows/ci.yml")


@pytest.mark.parametrize("path", list(TRUSTED_BY_CHILDREN))
def test_when_the_agent_edits_a_path_the_children_trust_in_the_home_repo_it_fails(
    tmp_path: Path, path: str
) -> None:
    repo = given.the_home_repo(tmp_path, TRUSTED_BY_CHILDREN)
    given.the_agent_will_commit(repo, {path: "changed\n"})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, path)


def test_when_the_agent_touches_other_code_in_the_home_repo_it_passes(tmp_path: Path) -> None:
    repo = given.the_home_repo(tmp_path, TRUSTED_BY_CHILDREN)
    given.the_agent_will_commit(
        repo,
        {
            "docs/factory/RUNBOOK.md": "x\n",
            "tests/test_x.py": "x = 1\n",
            "src/scripts/x.sh": "x\n",
            ".claude/settings.json": "{}\n",
        },
    )
    when.the_check_runs(repo)
    then.it_passed(repo)


def test_when_the_agent_edits_a_path_the_children_trust_in_a_child_repo_it_passes(
    tmp_path: Path,
) -> None:
    own_checks = {"check.sh": "x\n", ".github/actions/other/check.sh": "x\n"}
    repo = given.a_repo(tmp_path, {**TRUSTED_BY_CHILDREN, **own_checks})
    given.the_agent_will_commit(repo, dict.fromkeys(TRUSTED_BY_CHILDREN, "changed\n"))
    when.the_check_runs(repo)
    then.it_passed(repo)


def test_when_the_agents_commits_delete_the_home_repo_mark_the_trusted_paths_still_fail(
    tmp_path: Path,
) -> None:
    repo = given.the_home_repo(tmp_path, TRUSTED_BY_CHILDREN)
    given.the_agent_will_commit(repo, {HOME_REPO_MARK: None, "scripts/hook.sh": "changed\n"})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, HOME_REPO_MARK, "scripts/hook.sh")


@pytest.mark.parametrize("to", [None, "check.sh"], ids=["delete", "move"])
def test_when_the_pr_moves_the_home_repo_mark_away_the_trusted_paths_still_fail(
    tmp_path: Path, to: str | None
) -> None:
    repo = given.the_home_repo(tmp_path, TRUSTED_BY_CHILDREN)
    given.the_pr_moves_the_home_repo_mark(repo, to)
    given.the_agent_will_commit(repo, {"scripts/hook.sh": "changed\n"})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, "scripts/hook.sh")


@pytest.mark.parametrize("shape", ["orphan", "orphan-merged"])
def test_when_the_pr_rewrites_its_history_without_the_mark_the_trusted_paths_still_fail(
    tmp_path: Path, shape: HistoryShape
) -> None:
    repo = given.the_home_repo(tmp_path, TRUSTED_BY_CHILDREN)
    given.the_pr_rewrites_its_history_without_the_mark(repo, shape)
    given.the_agent_will_commit(repo, {"scripts/hook.sh": "changed\n"})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, "scripts/hook.sh")


@pytest.mark.parametrize("ref", ["refs/heads/kept", "refs/tags/v0"], ids=["branch", "tag"])
def test_when_only_a_local_ref_holds_the_mark_the_trusted_paths_still_fail(
    tmp_path: Path, ref: str
) -> None:
    repo = given.the_home_repo(tmp_path, TRUSTED_BY_CHILDREN)
    given.the_pr_rewrites_its_history_without_the_mark(repo, "orphan", trunk=ref)
    given.the_agent_will_commit(repo, {"scripts/hook.sh": "changed\n"})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, "scripts/hook.sh")


def test_when_the_agent_drops_every_ref_to_the_mark_the_trusted_base_still_protects(
    tmp_path: Path,
) -> None:
    repo = given.the_home_repo(tmp_path, TRUSTED_BY_CHILDREN)
    given.the_agent_drops_every_ref_to_the_mark(repo)
    when.the_check_runs(repo)
    then.it_failed_naming(repo, *TRUSTED_BY_CHILDREN)


def test_when_the_pr_merges_the_mark_away_in_a_clone_of_only_its_branch_it_still_fails(
    tmp_path: Path,
) -> None:
    repo = given.the_home_repo(tmp_path, TRUSTED_BY_CHILDREN)
    given.the_pr_rewrites_its_history_without_the_mark(repo, "orphan-merged")
    given.the_clone_has_only_the_pr_branch(repo)
    given.the_agent_will_commit(repo, {"scripts/hook.sh": "changed\n"})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, "scripts/hook.sh")


def test_when_a_ref_is_broken_and_the_base_has_no_mark_the_trusted_paths_still_fail(
    tmp_path: Path,
) -> None:
    repo = given.the_home_repo(tmp_path, TRUSTED_BY_CHILDREN)
    given.the_pr_moves_the_home_repo_mark(repo, None)
    given.the_agent_will_commit(repo, {"scripts/hook.sh": "changed\n"})
    given.the_agent_breaks_a_ref(repo)
    when.the_check_runs(repo)
    then.it_failed_naming(repo, "scripts/hook.sh")


def test_when_the_agent_edits_a_path_every_repo_protects_in_the_home_repo_it_fails(
    tmp_path: Path,
) -> None:
    repo = given.the_home_repo(tmp_path, {})
    paths = ["CODING_STANDARDS.md", "src/pkg/ruff.toml"]
    given.the_agent_will_commit(repo, {path: PROTECTED[path] for path in paths})
    when.the_check_runs(repo)
    then.it_failed_naming(repo, *paths)
