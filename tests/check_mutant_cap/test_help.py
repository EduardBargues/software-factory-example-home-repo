import pytest

from checks.python.check_mutant_cap.interface import main


def test_the_help_names_the_check_and_what_it_fails(
    capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("COLUMNS", "80")
    with pytest.raises(SystemExit):
        main(["--help"])

    assert capsys.readouterr().out == (
        "usage: check-mutant-cap [-h] [files ...]\n\n"
        "Fail a code file with more mutants than one PR can grade whole.\n\n"
        "positional arguments:\n"
        "  files       the files to check\n\n"
        "options:\n"
        "  -h, --help  show this help message and exit\n"
    )
