import os
import subprocess
import textwrap
from dataclasses import dataclass
from pathlib import Path

ACTION = Path(__file__).resolve().parents[2] / ".github/actions/load-shared-skills/action.yml"
HOME_REPO = "acme/Hub"


@dataclass
class Run:
    root: Path
    repository: str

    def skill(self) -> str:
        return (self.root / "checkout/.claude/skills/review/SKILL.md").read_text(encoding="utf-8")


def _write_skill(folder: Path, text: str) -> None:
    skill = folder / ".claude/skills/review/SKILL.md"
    skill.parent.mkdir(parents=True)
    skill.write_text(text, encoding="utf-8")


class _Given:
    def a_run_in(self, tmp_path: Path, repository: str) -> Run:
        _write_skill(tmp_path / "hub", "released")
        _write_skill(tmp_path / "checkout", "the PR's own")
        return Run(tmp_path, repository)


class _When:
    def it_loads_the_shared_skills(self, run: Run) -> None:
        script = textwrap.dedent(ACTION.read_text(encoding="utf-8").split("run: |\n")[1])
        env = {
            "PATH": os.environ["PATH"],
            "HUB_DIR": str(run.root / "hub"),
            "HUB_REF": "v0",
            "HUB_REPO": HOME_REPO,
            "GITHUB_REPOSITORY": run.repository,
        }
        subprocess.run(["bash", "-c", script], cwd=run.root / "checkout", env=env, check=True)


class _Then:
    def the_skill_is(self, run: Run, text: str) -> None:
        assert run.skill() == text


given = _Given()
when = _When()
then = _Then()
