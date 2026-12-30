import subprocess
from pathlib import Path

import pytest

from checks.python.check_brake_settings.interface import main
from tests.workdir import GivenFiles, Outcome, Scenario, ThenOutcome, Workdir

PYPROJECT = """\
[project]
name = "child"
dependencies = ["httpx>=0.27"]

[dependency-groups]
dev = ["ruff>=0.6"]

[tool.uv]
default-groups = ["dev"]

[tool.ruff]
line-length = 100

[tool.ruff.lint.per-file-ignores]
"tests/*" = ["ANN"]

[tool.mypy]
strict = true

[[tool.mypy.overrides]]
module = ["child.__main__"]
disallow_any_explicit = false

[tool.vulture]
min_confidence = 60

[tool.pytest.ini_options]
addopts = "--cov=child"

[tool.coverage.run]
branch = true

[tool.coverage.report]
fail_under = 80

[[tool.importlinter.contracts]]
name = "Adapters are independent"
modules = ["child.adapters.slack", "child.adapters.github"]
"""


class _Given(GivenFiles):
    def a_repo_with_every_brake_setting(self, scenario: Scenario) -> None:
        self.a_repo_with(scenario, PYPROJECT)

    def a_repo_with(self, scenario: Scenario, pyproject: str) -> None:
        self.files(scenario, {"README.md": "hi\n", "pyproject.toml": pyproject})
        scenario.commit()
        scenario.git("tag", "base")

    def a_repo_without_a_pyproject(self, scenario: Scenario) -> None:
        self.files(scenario, {"README.md": "hi\n"})
        scenario.commit()
        scenario.git("tag", "base")

    def the_agent_will_replace(self, scenario: Scenario, old: str, new: str) -> None:
        text = Path("pyproject.toml").read_text(encoding="utf-8")
        assert old in text
        self.the_agent_will_write(scenario, text.replace(old, new))

    def the_agent_will_write(self, scenario: Scenario, pyproject: str) -> None:
        self.files(scenario, {"pyproject.toml": pyproject})
        scenario.commit()

    def the_agent_will_delete_the_pyproject(self, scenario: Scenario) -> None:
        Path("pyproject.toml").unlink()
        scenario.commit()

    def a_replacement_ref_hides_the_last_commit(self, scenario: Scenario) -> None:
        stand_in = scenario.git("commit-tree", "base^{tree}", "-p", "base", "-m", "x").strip()
        scenario.git("replace", "HEAD", stand_in)

    def a_graft_hides_the_last_commit(self, scenario: Scenario) -> None:
        stand_in = scenario.git("commit-tree", "HEAD^{tree}", "-m", "x").strip()
        head = scenario.git("rev-parse", "HEAD").strip()
        Path(".git/info").mkdir(exist_ok=True)
        Path(".git/info/grafts").write_text(f"{head} {stand_in}\n", encoding="utf-8")


class _When:
    def the_check_runs(self, scenario: Scenario, *, base: str = "base") -> None:
        scenario.run(main, [str(Path.cwd()), base, "HEAD"])

    def the_check_runs_from_a_missing_base(self, scenario: Scenario) -> None:
        with pytest.raises(subprocess.CalledProcessError) as broken:
            self.the_check_runs(scenario, base="missing")
        scenario.outcome = Outcome(1, str(broken.value.stderr))


class _Then(ThenOutcome):
    def it_refused_naming(self, workdir: Workdir, *settings: str) -> None:
        assert workdir.outcome.code == 1, workdir.outcome.output
        assert workdir.outcome.output.splitlines() == sorted(settings)

    def it_broke_naming(self, workdir: Workdir, revision: str) -> None:
        assert revision in workdir.outcome.output, workdir.outcome.output


given = _Given()
when = _When()
then = _Then()
