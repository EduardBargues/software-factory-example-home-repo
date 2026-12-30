from pathlib import Path

from checks.python.mutation_run.interface import Graded, NothingToGrade, mutation_run
from tests.mutation_run.dsl import (
    ENGINE_PRICE,
    ENGINE_REFUND,
    ENGINE_STOCK,
    ENGINE_TOTAL,
    PRICE,
    STOCK,
    TOTAL,
    given,
)
from tests.workdir import Scenario

FEE = "def fee(price: int, rate: int) -> int:\n    kept = price * rate\n    return kept // 100\n"
ENGINE_FEE = (
    "export function fee(price: number, rate: number): number {\n"
    "  const kept = price * rate;\n  return kept / 100;\n}\n"
)
NOTHING = NothingToGrade("no changed code that coverage counts")


def a_shop_whose_fee_moves(scenario: Scenario, fee: str = FEE) -> None:
    given.a_shop_on_a_branch(scenario, price=f"{TOTAL}\n\n{FEE}", test="total(100)")
    PRICE.write_text(TOTAL, encoding="utf-8")
    scenario.write(
        {
            str(STOCK): fee,
            "tests/test_price.py": (
                "from shop.price import *\nfrom shop.stock import *\n\n\n"
                "def test_price() -> None:\n    total(100)\n    fee(100, 5)\n"
            ),
        }
    )
    scenario.commit()


def survivors(result: object) -> set[tuple[Path, int, bool | None]]:
    assert isinstance(result, Graded), result
    return {(found.file, found.line, found.new) for found in result.survivors}


def test_a_function_moved_unedited_into_a_new_file_leaves_nothing_to_grade(
    scenario: Scenario,
) -> None:
    a_shop_whose_fee_moves(scenario)

    assert mutation_run(Path.cwd(), "changes") == NOTHING


def test_a_function_moved_with_its_indentation_changed_leaves_nothing_to_grade(
    scenario: Scenario,
) -> None:
    a_shop_whose_fee_moves(scenario, FEE.replace("    ", "        "))

    assert mutation_run(Path.cwd(), "changes") == NOTHING


def test_only_the_edited_line_of_a_moved_function_is_graded(scenario: Scenario) -> None:
    a_shop_whose_fee_moves(scenario, FEE.replace("// 100", "// 1000"))

    assert survivors(mutation_run(Path.cwd(), "changes")) == {(STOCK, 3, True)}


def test_new_code_beside_moved_code_is_graded(scenario: Scenario) -> None:
    a_shop_whose_fee_moves(
        scenario, f"{FEE}\n\ndef tax(price: int) -> int:\n    return price + 21\n"
    )

    assert survivors(mutation_run(Path.cwd(), "changes")) == {(STOCK, 7, True)}


def test_survivors_on_moved_lines_of_a_touched_file_are_old(scenario: Scenario) -> None:
    a_shop_whose_fee_moves(scenario, FEE.replace("// 100", "// 1000"))

    found = survivors(mutation_run(Path.cwd(), "files"))

    assert (STOCK, 3, True) in found
    assert {new for file, line, new in found if file == STOCK and line != 3} == {False}


def test_an_engine_function_moved_unedited_into_a_new_file_leaves_nothing_to_grade(
    scenario: Scenario,
) -> None:
    given.an_engine_on_a_branch(
        scenario, price=f"{ENGINE_TOTAL}\n{ENGINE_REFUND}", test="total(100)"
    )
    ENGINE_PRICE.write_text(ENGINE_TOTAL, encoding="utf-8")
    ENGINE_STOCK.write_text(ENGINE_REFUND, encoding="utf-8")
    scenario.commit()

    assert mutation_run(Path.cwd(), "changes") == NOTHING


def test_a_copy_of_a_file_that_moved_is_not_graded_where_unedited(scenario: Scenario) -> None:
    given.a_shop_on_a_branch(scenario, price=f"{TOTAL}\n\n{FEE}", test="total(100)")
    PRICE.rename(STOCK)
    scenario.write(
        {
            "src/shop/copied.py": f"{FEE}\n\n{TOTAL.replace('+ 5', '+ 21')}",
            "tests/test_price.py": (
                "from shop.stock import *\n\n\ndef test_price() -> None:\n    total(100)\n"
            ),
        }
    )
    scenario.commit()

    assert survivors(mutation_run(Path.cwd(), "changes")) == {(Path("src/shop/copied.py"), 7, True)}


def test_new_code_is_graded_whatever_colors_git_is_set_to_use(scenario: Scenario) -> None:
    a_shop_whose_fee_moves(scenario, FEE.replace("// 100", "// 1000"))
    scenario.git("config", "color.diff.new", "blue")

    assert survivors(mutation_run(Path.cwd(), "changes")) == {(STOCK, 3, True)}


def an_engine_whose_fee_moves(scenario: Scenario, fee: str) -> None:
    given.an_engine_on_a_branch(scenario, price=f"{ENGINE_TOTAL}\n{ENGINE_FEE}", test="total(100)")
    ENGINE_PRICE.write_text(ENGINE_TOTAL, encoding="utf-8")
    ENGINE_STOCK.write_text(fee, encoding="utf-8")
    scenario.commit()


def test_only_the_edited_line_of_a_moved_engine_function_is_graded(scenario: Scenario) -> None:
    an_engine_whose_fee_moves(scenario, ENGINE_FEE.replace("/ 100", "/ 1000"))

    assert survivors(mutation_run(Path.cwd(), "changes")) == {(ENGINE_STOCK, 3, True)}


def test_new_engine_code_beside_moved_code_is_graded(scenario: Scenario) -> None:
    tax = "export function tax(price: number): number {\n  return price + 21;\n}\n"
    an_engine_whose_fee_moves(scenario, f"{ENGINE_FEE}\n{tax}")

    found = survivors(mutation_run(Path.cwd(), "changes"))

    assert found == {(ENGINE_STOCK, 6, True), (ENGINE_STOCK, 7, True)}


def test_moved_code_is_found_from_another_directory_before_it_is_committed(
    scenario: Scenario,
) -> None:
    given.a_shop_on_a_branch(scenario, price=f"{TOTAL}\n\n{FEE}", test="total(100)")
    PRICE.write_text(TOTAL, encoding="utf-8")
    STOCK.write_text(FEE, encoding="utf-8")
    repo = Path.cwd()
    scenario.monkeypatch.chdir(scenario.tmp_path)

    assert mutation_run(repo, "changes") == NOTHING


def test_a_changed_line_in_a_file_with_an_accented_name_is_graded(scenario: Scenario) -> None:
    given.a_shop_on_a_branch(scenario, test="total(100)")
    scenario.write({"src/shop/café.py": TOTAL.replace("+ 5", "+ 21")})
    scenario.commit()

    assert survivors(mutation_run(Path.cwd(), "changes")) == {(Path("src/shop/café.py"), 2, True)}
