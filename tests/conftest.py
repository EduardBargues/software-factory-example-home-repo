from pathlib import Path

import pytest

from tests.dsl import Scenario


@pytest.fixture
def scenario(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> Scenario:
    return Scenario(tmp_path, monkeypatch, capsys)
