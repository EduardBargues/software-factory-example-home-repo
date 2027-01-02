import pytest

from checks.python.check_brake_settings.interface import main


def test_a_missing_argument_is_refused_naming_the_check(
    capsys: pytest.CaptureFixture[str],
) -> None:
    with pytest.raises(SystemExit) as refused:
        main(["repo", "base"])

    assert refused.value.code == 2
    assert "check-brake-settings: error: the following arguments are required: head" in (
        capsys.readouterr().err
    )
