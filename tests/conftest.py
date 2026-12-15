from pathlib import Path

import pytest

from tests.dsl import Scenario
from tests.shared_checks_dsl import Workdir


@pytest.fixture
def scenario(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> Scenario:
    return Scenario(tmp_path, monkeypatch, capsys)


@pytest.fixture
def workdir(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> Workdir:
    return Workdir(tmp_path, monkeypatch, capsys)
