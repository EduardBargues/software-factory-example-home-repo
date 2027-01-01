from pathlib import Path

from checks.python.mutation_run.interface import (
    FileScore,
    Graded,
    MutantCount,
    NoEarlierScore,
    NothingToGrade,
    Score,
    count_whole_file_mutants,
    grade_whole_files,
)
from tests.mutation_run.dsl import (
    ENGINE_PRICE,
    PRICE,
    REFUND,
    STOCK,
    given,
    remember_working_tree,
    then,
)
from tests.workdir import Scenario

UNCOMPARED = NoEarlierScore("the caller compares it", "")


def graded_whole(scenario: Scenario, *also: Path) -> Graded | NothingToGrade:
    remember_working_tree(scenario)
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)
    result = grade_whole_files(repo, None, [str(file) for file in also])
    scenario.monkeypatch.chdir(repo)
    assert isinstance(result, Graded | NothingToGrade), result
    return result


def counted_whole(scenario: Scenario, *files: Path) -> MutantCount:
    remember_working_tree(scenario)
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)
    counted = count_whole_file_mutants(repo, "origin/main", [str(file) for file in files])
    scenario.monkeypatch.chdir(repo)
    assert isinstance(counted, MutantCount), counted
    return counted


def survivors(result: Graded | NothingToGrade) -> set[tuple[Path, int, bool | None]]:
    assert isinstance(result, Graded), result
    return {(found.file, found.line, found.new) for found in result.survivors}


def scores(result: Graded | NothingToGrade) -> dict[Path, Score]:
    assert isinstance(result, Graded), result
    return {score.file: score.now for score in result.files}


def test_a_touched_file_is_graded_whole_without_its_earlier_score(scenario: Scenario) -> None:
    given.a_changed_line_beside_an_unchanged_one_no_test_checks(scenario)

    result = graded_whole(scenario)

    assert survivors(result) == {(PRICE, 6, False)}
    assert isinstance(result, Graded)
    assert result.files == (FileScore(PRICE, Score(2, 4), UNCOMPARED),)


def test_a_named_file_the_branch_left_unchanged_is_graded_whole(scenario: Scenario) -> None:
    given.a_change_in_a_python_test(scenario)

    result = graded_whole(scenario, PRICE)

    assert survivors(result) == {(PRICE, 2, False)}
    assert scores(result) == {PRICE: Score(0, 2)}
    then.the_working_tree_was_unchanged(scenario)


def test_a_named_engine_file_is_graded_whole(scenario: Scenario) -> None:
    given.a_change_in_an_engine_test(scenario)

    result = graded_whole(scenario, ENGINE_PRICE)

    assert {(file, new) for file, _, new in survivors(result)} == {(ENGINE_PRICE, False)}
    assert set(scores(result)) == {ENGINE_PRICE}


def test_a_named_file_that_isnt_code_is_left_out(scenario: Scenario) -> None:
    given.a_change_in_a_python_test(scenario)

    result = graded_whole(scenario, Path("README.md"))

    assert result == NothingToGrade("no changed code that coverage counts")


def test_every_mutant_of_a_touched_file_is_counted(scenario: Scenario) -> None:
    given.a_changed_line_beside_an_unchanged_one_no_test_checks(scenario)

    assert counted_whole(scenario) == MutantCount(engine=0, python=4)


def test_a_deleted_file_is_neither_counted_nor_graded(scenario: Scenario) -> None:
    given.a_shop_on_a_branch(scenario, test="assert True")
    scenario.git("rm", "-q", str(PRICE))
    scenario.commit()

    assert counted_whole(scenario, PRICE) == MutantCount(engine=0, python=0)
    assert graded_whole(scenario, PRICE) == NothingToGrade("no changed code that coverage counts")


def test_the_count_matches_the_mutants_the_whole_grading_runs(scenario: Scenario) -> None:
    given.a_changed_python_line_and_engine_line_no_test_checks(scenario)

    counted = counted_whole(scenario)
    result = graded_whole(scenario)

    assert isinstance(result, Graded)
    assert counted.engine + counted.python == result.caught + len(result.survivors)
    then.the_working_tree_was_unchanged(scenario)


def test_every_mutant_of_a_named_engine_file_is_counted(scenario: Scenario) -> None:
    given.a_change_in_an_engine_test(scenario)

    counted = counted_whole(scenario, ENGINE_PRICE, Path("README.md"))

    assert counted == MutantCount(engine=2, python=0)


def test_whole_files_are_those_touched_since_the_base_that_is_named(scenario: Scenario) -> None:
    given.a_changed_line_no_test_checks(scenario)
    scenario.write({str(STOCK): REFUND})
    scenario.commit()

    result = grade_whole_files(Path.cwd(), "HEAD^", [])

    assert isinstance(result, Graded), result
    assert {score.file for score in result.files} == {STOCK}
