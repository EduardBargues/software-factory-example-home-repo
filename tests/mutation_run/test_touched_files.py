from pathlib import Path

import pytest

from checks.python.mutation_run.interface import (
    Failed,
    FileScore,
    Graded,
    NoEarlierScore,
    NothingToGrade,
    Score,
    mutation_run,
)
from tests.mutation_run.dsl import (
    ENGINE_PRICE,
    ENGINE_REFUND,
    ENGINE_STOCK,
    ENGINE_TOTAL,
    PRICE,
    PYPROJECT,
    REFUND,
    STOCK,
    TOTAL,
    given,
    then,
    working_tree,
)
from tests.workdir import Scenario

BOTH = f"{TOTAL}\n\n{REFUND}"
ENGINE_BOTH = f"{ENGINE_TOTAL}\n{ENGINE_REFUND}"
TAXED = TOTAL.replace("5", "21")
ADDED = NoEarlierScore("the branch added it", "")
UNBREAKABLE = NoEarlierScore("nothing in it could be broken", "")


def graded(scenario: Scenario) -> Graded:
    before = working_tree()
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)
    result = mutation_run(repo, "files")
    scenario.monkeypatch.chdir(repo)
    assert isinstance(result, Graded), result
    assert working_tree() == before
    return result


def survivors(result: Graded) -> set[tuple[Path, int, bool | None]]:
    return {(found.file, found.line, found.new) for found in result.survivors}


def python_test(scenario: Scenario, body: str) -> None:
    text = f"from shop.price import *\n\n\ndef test_price() -> None:\n    {body}\n"
    scenario.write({"tests/test_price.py": text})


def test_an_old_gap_beside_a_changed_line_is_listed_as_old(scenario: Scenario) -> None:
    given.a_changed_line_beside_an_unchanged_one_no_test_checks(scenario)
    python_test(scenario, "total(100)\n    refund(100)")

    result = graded(scenario)

    assert survivors(result) == {(PRICE, 2, True), (PRICE, 6, False)}


def test_the_score_before_the_change_comes_from_the_earlier_tests(scenario: Scenario) -> None:
    scenario.write({"src/shop/extra.py": REFUND})
    given.a_shop_on_a_branch(scenario, price=BOTH, test="total(100)\n    refund(100)")
    PRICE.write_text(BOTH.replace("5", "21"), encoding="utf-8")
    python_test(scenario, "assert total(100) == 121\n    refund(100)")
    scenario.commit()

    result = graded(scenario)

    assert result.files == (FileScore(PRICE, now=Score(2, 4), before=Score(0, 4)),)
    assert (result.caught, survivors(result)) == (2, {(PRICE, 6, False)})


def test_an_engine_file_has_its_old_gaps_and_its_earlier_score(scenario: Scenario) -> None:
    scenario.write({str(ENGINE_STOCK): ENGINE_REFUND})
    given.an_engine_on_a_branch(scenario, price=ENGINE_BOTH, test="total(100);\n  refund(100)")
    ENGINE_PRICE.write_text(ENGINE_BOTH.replace("+ 5", "+ 21"), encoding="utf-8")
    test = Path("sandcastle/price.test.ts")
    test.write_text(
        test.read_text(encoding="utf-8").replace(
            "  total(100);", "  assert.equal(total(100), 121);"
        ),
        encoding="utf-8",
    )
    scenario.commit()

    result = graded(scenario)

    assert survivors(result) == {(ENGINE_PRICE, 5, False), (ENGINE_PRICE, 6, False)}
    assert result.files == (FileScore(ENGINE_PRICE, now=Score(2, 4), before=Score(0, 4)),)


def test_a_base_with_the_rising_baseline_still_gives_an_earlier_score(scenario: Scenario) -> None:
    given.an_engine_whose_base_has_the_rising_baseline(scenario)

    (engine,) = graded(scenario).files

    assert isinstance(engine.before, Score)


def test_an_old_engine_mutant_beside_a_changed_line_is_run(scenario: Scenario) -> None:
    given.a_changed_engine_line_beside_an_unchanged_one_that_leaves_a_trace_when_broken(scenario)

    result = graded(scenario)

    assert {new for _, _, new in survivors(result)} == {False}
    then.a_mutant_of_an_unchanged_line_ran(scenario)


def test_a_change_that_only_deletes_code_grades_the_rest_of_the_file(scenario: Scenario) -> None:
    given.a_shop_on_a_branch(scenario, price=BOTH, test="total(100)")
    PRICE.write_text(TOTAL, encoding="utf-8")
    scenario.commit()

    result = graded(scenario)

    assert survivors(result) == {(PRICE, 2, False)}
    assert result.files == (FileScore(PRICE, now=Score(0, 2), before=Score(0, 4)),)


def test_an_engine_change_that_only_deletes_code_grades_the_rest(scenario: Scenario) -> None:
    given.an_engine_change_that_only_deletes_code(scenario)

    result = graded(scenario)

    assert survivors(result) == {(ENGINE_PRICE, 1, False), (ENGINE_PRICE, 2, False)}
    assert result.files == (FileScore(ENGINE_PRICE, now=Score(0, 2), before=Score(0, 4)),)


def test_a_renamed_file_is_compared_with_its_old_path(scenario: Scenario) -> None:
    price = f"{BOTH}\n\nTAX = 5\n"
    given.a_shop_on_a_branch(scenario, price=price, test="assert total(100) == 105")
    scenario.git("mv", str(PRICE), str(STOCK))
    STOCK.write_text(price.replace("TAX = 5", "TAX = 21"), encoding="utf-8")
    test = Path("tests/test_price.py")
    test.write_text(
        test.read_text(encoding="utf-8").replace("shop.price", "shop.stock"), encoding="utf-8"
    )
    scenario.commit()

    assert graded(scenario).files == (FileScore(STOCK, now=Score(2, 4), before=Score(2, 4)),)


@pytest.mark.parametrize("committed", [True, False])
def test_an_added_file_has_no_earlier_score(scenario: Scenario, *, committed: bool) -> None:
    given.an_untracked_file_no_test_runs(scenario)
    if committed:
        scenario.commit()

    result = graded(scenario)

    assert survivors(result) == {(STOCK, 2, True)}
    assert result.files == (FileScore(STOCK, now=Score(0, 2), before=ADDED),)


def test_an_earlier_file_nothing_could_break_has_no_earlier_score(scenario: Scenario) -> None:
    given.a_shop_on_a_branch(scenario, price="TAX = 5\n", test="assert TAX")
    PRICE.write_text(f"TAX = 5\n\n\n{TOTAL}", encoding="utf-8")
    scenario.commit()

    assert graded(scenario).files == (FileScore(PRICE, now=Score(0, 2), before=UNBREAKABLE),)


def test_an_earlier_run_that_fails_leaves_the_current_score(scenario: Scenario) -> None:
    given.a_changed_line_every_test_checks(scenario)

    result = graded(scenario)

    [file] = result.files
    assert (file.file, file.now) == (PRICE, Score(2, 2))
    assert isinstance(file.before, NoEarlierScore)
    assert file.before.reason == "the earlier tests fail"
    assert "assert total(100) == 121" in file.before.output


def test_an_earlier_engine_run_that_fails_leaves_the_python_scores(scenario: Scenario) -> None:
    given.an_engine_on_a_branch(
        scenario, test="assert.equal(total(100), 121)", python_test="total(100)"
    )
    given.tax_is_added(ENGINE_PRICE)
    given.tax_is_added(PRICE)
    scenario.commit()

    engine, python = graded(scenario).files

    assert (engine.file, engine.now) == (ENGINE_PRICE, Score(2, 2))
    assert isinstance(engine.before, NoEarlierScore)
    assert engine.before.reason == "the earlier tests fail"
    assert python == FileScore(PRICE, now=Score(0, 2), before=Score(0, 2))


def test_an_earlier_run_mutmut_cannot_finish_says_the_tool_failed(scenario: Scenario) -> None:
    given.mutmut_fails(scenario)
    scenario.write({"pyproject.toml": PYPROJECT})
    python_test(scenario, "total(100)")

    [file] = graded(scenario).files

    assert file.now == Score(0, 2)
    assert isinstance(file.before, NoEarlierScore)
    assert file.before.reason == "mutmut failed on the earlier code"
    assert "none match any mutant key" in file.before.output


def test_earlier_settings_that_cannot_be_read_leave_the_current_score(scenario: Scenario) -> None:
    given.a_shop(scenario, test="total(100)")
    Path("pyproject.toml").unlink()
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()
    scenario.write({"pyproject.toml": PYPROJECT, str(PRICE): TAXED})

    [file] = graded(scenario).files

    assert file.now == Score(0, 2)
    assert isinstance(file.before, NoEarlierScore)
    assert file.before.reason == "the earlier settings can't be read"
    assert "pyproject.toml" in file.before.output


def test_the_earlier_code_runs_in_a_repo_below_the_git_root(scenario: Scenario) -> None:
    shop = Path("shop-repo")
    shop.mkdir()
    scenario.monkeypatch.chdir(shop)
    given.a_shop(scenario, test="total(100)")
    scenario.monkeypatch.chdir("..")
    scenario.start_feature_branch_in_a_clone()
    scenario.monkeypatch.chdir(shop)
    PRICE.write_text(TAXED, encoding="utf-8")

    assert graded(scenario).files == (FileScore(PRICE, now=Score(0, 2), before=Score(0, 2)),)


def test_a_deleted_file_leaves_nothing_to_grade(scenario: Scenario) -> None:
    scenario.write({str(STOCK): REFUND})
    given.a_shop_on_a_branch(scenario, test="total(100)")
    STOCK.unlink()
    scenario.commit()

    assert mutation_run(Path.cwd(), "files") == NothingToGrade(
        "no changed code that coverage counts"
    )


def test_a_touched_file_nothing_can_break_leaves_nothing_to_grade(scenario: Scenario) -> None:
    given.a_shop_on_a_branch(scenario, price="TAX = 5\n", test="assert TAX")
    PRICE.write_text("TAX = 21\n", encoding="utf-8")

    assert mutation_run(Path.cwd(), "files") == NothingToGrade("nothing in this code can be broken")


def test_touched_files_need_a_base_commit(scenario: Scenario) -> None:
    given.no_base_commit(scenario)

    assert mutation_run(Path.cwd(), "files") == Failed(
        "no base commit to compare the changes with", ""
    )


def test_changed_lines_are_all_new_and_have_no_file_scores(scenario: Scenario) -> None:
    given.a_changed_line_no_test_checks(scenario)

    result = mutation_run(Path.cwd(), "changes")

    assert isinstance(result, Graded), result
    assert survivors(result) == {(PRICE, 2, True)}
    assert result.files == ()


def test_the_whole_repo_has_neither_new_nor_old_gaps(scenario: Scenario) -> None:
    given.an_unchanged_line_no_test_checks(scenario)

    result = mutation_run(Path.cwd(), "all")

    assert isinstance(result, Graded), result
    assert survivors(result) == {(PRICE, 6, None)}
    assert result.files == ()


def test_an_engine_mutant_that_overlaps_a_changed_line_is_new(scenario: Scenario) -> None:
    given.a_changed_engine_line_no_test_checks(scenario)

    assert survivors(graded(scenario)) == {(ENGINE_PRICE, 1, True), (ENGINE_PRICE, 2, True)}


@pytest.mark.parametrize("staged", [True, False])
def test_a_file_that_only_moved_is_compared_with_its_old_path(
    scenario: Scenario, *, staged: bool
) -> None:
    given.a_shop_on_a_branch(scenario, price=BOTH, test="assert total(100) == 105")
    PRICE.rename(STOCK)
    test = Path("tests/test_price.py")
    test.write_text(
        test.read_text(encoding="utf-8").replace("shop.price", "shop.stock"), encoding="utf-8"
    )
    if staged:
        scenario.git("add", "-A")
    status = scenario.git("status", "--porcelain")

    result = graded(scenario)

    assert scenario.git("status", "--porcelain") == status
    assert survivors(result) == {(STOCK, 6, False)}
    assert result.files == (FileScore(STOCK, now=Score(2, 4), before=Score(2, 4)),)


@pytest.mark.parametrize("path", [Path("scripts/price.py"), Path("tools/price.ts")])
def test_a_file_moved_in_from_ungraded_code_was_not_graded_before(
    scenario: Scenario, path: Path
) -> None:
    engine = path.suffix == ".ts"
    scenario.write({str(path): ENGINE_REFUND if engine else REFUND})
    given.an_engine_on_a_branch(scenario, test="total(100)")
    moved = ENGINE_STOCK if engine else STOCK
    path.rename(moved)

    assert graded(scenario).files == (
        FileScore(moved, now=Score(0, 2), before=NoEarlierScore("it wasn't graded before", "")),
    )


def test_a_file_the_base_left_out_of_coverage_was_not_graded_before(scenario: Scenario) -> None:
    given.a_change_in_a_file_left_out_of_coverage(scenario)
    scenario.write({"pyproject.toml": PYPROJECT})

    assert graded(scenario).files == (
        FileScore(PRICE, now=Score(0, 2), before=NoEarlierScore("it wasn't graded before", "")),
    )


@pytest.mark.parametrize("settings", [b"# \xff\n", b"[tool]\nhatch = 'x'\n", b"tool = 1\n"])
def test_earlier_settings_that_make_no_sense_leave_the_current_score(
    scenario: Scenario, settings: bytes
) -> None:
    given.a_shop(scenario, test="total(100)")
    Path("pyproject.toml").write_bytes(settings)
    scenario.commit()
    scenario.start_feature_branch_in_a_clone()
    scenario.write({"pyproject.toml": PYPROJECT, str(PRICE): TAXED})

    [file] = graded(scenario).files

    assert file.now == Score(0, 2)
    assert isinstance(file.before, NoEarlierScore)
    assert file.before.reason == "the earlier settings can't be read"


def test_earlier_code_git_cannot_check_out_leaves_the_current_score(scenario: Scenario) -> None:
    scenario.write({"README.md": "A shop.\n"})
    given.a_shop_on_a_branch(scenario, test="total(100)")
    PRICE.write_text(TAXED, encoding="utf-8")
    blob = scenario.git("rev-parse", "HEAD:README.md").strip()
    Path(".git/objects", blob[:2], blob[2:]).unlink()

    [file] = graded(scenario).files

    assert file.now == Score(0, 2)
    assert isinstance(file.before, NoEarlierScore)
    assert file.before.reason == "the earlier code can't be checked out"
    assert "README.md" in file.before.output


def test_a_run_inside_a_git_hook_leaves_the_repo_alone(scenario: Scenario) -> None:
    given.a_shop_on_a_branch(scenario, test="total(100)")
    PRICE.write_text(TAXED, encoding="utf-8")
    scenario.write({str(STOCK): REFUND})
    scenario.git("add", "-A")
    status = scenario.git("status", "--porcelain")
    scenario.monkeypatch.setenv("GIT_DIR", str(Path.cwd() / ".git"))
    scenario.monkeypatch.setenv("GIT_INDEX_FILE", str(Path.cwd() / ".git/index"))

    result = graded(scenario)

    assert result.files == (
        FileScore(PRICE, now=Score(0, 2), before=Score(0, 2)),
        FileScore(STOCK, now=Score(0, 2), before=ADDED),
    )
    assert scenario.git("status", "--porcelain") == status


def test_earlier_tests_that_start_python_get_the_earlier_code(scenario: Scenario) -> None:
    started = (
        "import subprocess, sys\n    "
        "code = 'from shop.price import total; print(total(100))'\n    "
        "out = subprocess.run([sys.executable, '-c', code], capture_output=True, text=True)\n    "
        "total(100)\n    "
    )
    given.a_shop_on_a_branch(scenario, test=f"{started}assert out.stdout == '105\\n'")
    PRICE.write_text(TAXED, encoding="utf-8")
    python_test(scenario, f"{started}assert out.stdout == '121\\n'")

    assert graded(scenario).files == (FileScore(PRICE, now=Score(0, 2), before=Score(0, 2)),)


def test_a_file_that_was_not_graded_before_leaves_the_other_scores(scenario: Scenario) -> None:
    scenario.write({"scripts/stock.py": REFUND})
    given.a_shop_on_a_branch(scenario, test="total(100)")
    Path("scripts/stock.py").rename(STOCK)
    PRICE.write_text(TAXED, encoding="utf-8")

    assert graded(scenario).files == (
        FileScore(PRICE, now=Score(0, 2), before=Score(0, 2)),
        FileScore(STOCK, now=Score(0, 2), before=NoEarlierScore("it wasn't graded before", "")),
    )


def test_the_tests_still_find_code_on_the_python_path(scenario: Scenario) -> None:
    library = scenario.tmp_path / "library"
    library.mkdir()
    (library / "rates.py").write_text("VAT = 21\n", encoding="utf-8")
    scenario.monkeypatch.setenv("PYTHONPATH", str(library))
    given.a_shop_on_a_branch(scenario, test="import rates\n    total(rates.VAT)")
    PRICE.write_text(TAXED, encoding="utf-8")

    assert graded(scenario).files == (FileScore(PRICE, now=Score(0, 2), before=Score(0, 2)),)
