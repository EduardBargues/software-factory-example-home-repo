from pytest_mock import MockerFixture

from __PKG__.version.interface import current_version


class Scenario:
    def __init__(self, mocker: MockerFixture) -> None:
        self.mocker = mocker
        self.version = ""


class _Given:
    def the_package(self, scenario: Scenario) -> None: ...


class _When:
    def its_version_is_read(self, scenario: Scenario) -> None:
        scenario.version = current_version()


class _Then:
    def the_version_is(self, scenario: Scenario, expected: str) -> None:
        assert scenario.version == expected


given = _Given()
when = _When()
then = _Then()
