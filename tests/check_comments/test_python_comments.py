import pytest

from tests.check_comments.dsl import given, then, when
from tests.workdir import Scenario


def test_when_comments_and_docstrings_are_counted(scenario: Scenario) -> None:
    given.a_repo_with(
        scenario,
        files={
            "a.py": '"""Module."""\n# leading\nvalue = 1  # trailing\n\n\n'
            'class Thing:\n    """Class.\n\n    More.\n    """\n\n'
            '    def run(self) -> None:\n        """Method."""\n',
        },
    )
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.py": 5})


def test_when_a_hash_is_inside_a_string(scenario: Scenario) -> None:
    given.a_repo_with(
        scenario, files={"a.py": 'url = "https://example.com/#anchor"\ntext = "# not one"\n'}
    )
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={})


def test_when_a_shebang_opens_the_file(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files={"a.py": "#!/usr/bin/env python3\nvalue = 1\n"})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={})


def test_when_a_script_metadata_block_opens_the_file(scenario: Scenario) -> None:
    given.a_repo_with(
        scenario,
        files={
            "a.py": '#!/usr/bin/env python3\n# /// script\n# requires-python = ">=3.11"\n'
            '# dependencies = ["fastembed==0.10.0"]\n# ///\nvalue = 1\n',
        },
    )
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={})


def test_when_script_metadata_lines_appear_outside_the_block(scenario: Scenario) -> None:
    given.a_repo_with(
        scenario,
        files={"a.py": 'value = 1\n# /// script\n# dependencies = ["x"]\n# ///\n'},
    )
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.py": 3})


def test_when_a_comment_follows_a_script_metadata_block_without_a_shebang(
    scenario: Scenario,
) -> None:
    given.a_repo_with(
        scenario,
        files={"a.py": '# /// script\n# dependencies = ["x"]\n# ///\n# counted\nvalue = 1\n'},
    )
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.py": 1})


@pytest.mark.parametrize(
    ("source", "count"),
    [
        ("# /// scripts\n# x\n# ///\n", 3),
        ("# /// script\nvalue = 1\n# ///\n", 2),
        ("# /// script\n# x\n", 2),
    ],
    ids=["another-block-type", "code-inside", "never-closed"],
)
def test_when_the_opening_lines_are_not_a_script_metadata_block(
    scenario: Scenario, source: str, count: int
) -> None:
    given.a_repo_with(scenario, files={"a.py": source})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.py": count})


@pytest.mark.parametrize(
    "directive",
    [
        "# noqa",
        "# noqa: E501",
        "# noqa: E501, PLR0913",
        "# type: ignore",
        "# type: ignore[attr-defined]",
        "# nosec",
        "# nosec B603",
        "# pragma: no cover",
        "# pragma: no mutate",
        "# eslint-disable-next-line no-console",
        "# oxlint-disable",
        "# biome-ignore lint/style/useConst: the reason Biome requires",
        "# shellcheck disable=SC2086,SC2034",
        "# zizmor: ignore[template-injection]",
        "# gitleaks:allow",
        "# @ts-expect-error",
        "# SPDX-License-Identifier: MIT OR Apache-2.0",
        "# type: ignore  # noqa: E501",
        "# noqa: E501  # pragma: no mutate",
    ],
)
def test_when_a_directive_has_only_its_own_syntax(scenario: Scenario, directive: str) -> None:
    given.a_repo_with(scenario, files={"a.py": f"value = 1  {directive}\n"})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={})


@pytest.mark.parametrize(
    "comment",
    [
        "# pragma: no cover - PIPE guarantees both",
        "# pragma: no mutate: a reworded log message",
        "# pragma: no mutate  # a reworded log message",
        "# pragma:  no  mutate",
        "# pragma: no mutate because it is noise",
        "# noise pragma: no mutate",
        "# noqa: E501 the line is long",
        "# nosec B603 trusted input",
        "# @ts-expect-error the types are wrong",
        "# noqa  # explain later",
    ],
)
def test_when_prose_follows_a_directive(scenario: Scenario, comment: str) -> None:
    given.a_repo_with(scenario, files={"a.py": f"value = 1  {comment}\n"})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.py": 1})


@pytest.mark.parametrize(
    "comment",
    [
        "# @ts-ignore",
        "# @ts-nocheck",
        "# fmt: off",
        "# fmt: skip",
        "# shellcheck source=x",
        "# Stryker disable next-line all: Stryker never reads Python",
    ],
)
def test_when_a_directive_is_not_on_the_list(scenario: Scenario, comment: str) -> None:
    given.a_repo_with(scenario, files={"a.py": f"value = 1  {comment}\n"})
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"a.py": 1})


def test_when_a_script_has_no_extension(scenario: Scenario) -> None:
    given.a_repo_with(
        scenario,
        files={
            "tool": "#!/usr/bin/env python3\n# note\n",
            "run": "#!/bin/sh\n# shell note\n",
            "run.sh": "# shell note\n",
        },
    )
    when.the_ban_is_adopted(scenario)
    then.the_baseline_counted(scenario, counts={"tool": 1, "run": 1, "run.sh": 1})


def test_when_python_cannot_be_parsed(scenario: Scenario) -> None:
    given.a_repo_with(scenario, files={"a.py": "def broken(:\n"})
    when.the_ban_is_adopted(scenario)
    then.it_failed(scenario, saying=["cannot read a.py"])
