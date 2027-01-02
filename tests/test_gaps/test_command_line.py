import json
import re
import time
from collections.abc import Iterator
from pathlib import Path

import pytest

from checks.python.test_gaps.interface import main
from tests.mutation_run.dsl import given
from tests.workdir import Scenario

GRADED = Path("graded.json")
NOW_IN_UTC = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d+\+00:00")


@pytest.fixture
def local_time_ahead_of_utc(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    with monkeypatch.context() as local:
        local.setenv("TZ", "IST-05:30")
        time.tzset()
        yield
    time.tzset()


def test_the_help_names_the_command_and_its_dates_file(
    capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("COLUMNS", "80")
    with pytest.raises(SystemExit):
        main(["--help"])

    assert capsys.readouterr().out == (
        "usage: test-gaps-file [-h] graded\n\n"
        "Print the file graded longest ago and record it as graded now.\n\n"
        "positional arguments:\n"
        "  graded      JSON file of the last time each file was graded\n\n"
        "options:\n"
        "  -h, --help  show this help message and exit\n"
    )


@pytest.mark.usefixtures("local_time_ahead_of_utc")
def test_the_dates_are_kept_sorted_indented_and_in_utc(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")
    GRADED.write_text(
        json.dumps({"src/shop/price.py": "2026-12-01T07:00:00+00:00"}), encoding="utf-8"
    )

    scenario.run(main, [str(GRADED)])

    assert scenario.outcome.output == "src/shop/__init__.py\n"
    kept = GRADED.read_text(encoding="utf-8")
    assert kept.startswith('{\n  "src/shop/__init__.py": "')
    assert kept.endswith('",\n  "src/shop/price.py": "2026-12-01T07:00:00+00:00"\n}\n')
    assert NOW_IN_UTC.fullmatch(json.loads(kept)["src/shop/__init__.py"])
