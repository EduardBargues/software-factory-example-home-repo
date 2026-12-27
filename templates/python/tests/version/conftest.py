import pytest
from pytest_mock import MockerFixture

from tests.version.dsl import Scenario


@pytest.fixture
def scenario(mocker: MockerFixture) -> Scenario:
    return Scenario(mocker)
