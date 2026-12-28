from __PKG__.version.interface import current_version


def test_version_is_the_packages_own() -> None:
    assert current_version() == "0.0.0"
