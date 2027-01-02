from checks.python.mutation_run.interface import Graded
from tests.mutation_run.dsl import ENGINE_PRICE, Result
from tests.mutation_run.dsl import given as shop
from tests.workdir import Scenario

AT_COLUMN_ZERO = (
    "export function total(price: number): number {\nlet sum = price;\nsum += 5;\nreturn sum;\n}\n"
)


class _Given:
    def a_changed_engine_line_at_column_zero_no_test_checks(self, scenario: Scenario) -> None:
        shop.an_engine_on_a_branch(scenario, price=AT_COLUMN_ZERO, test="total(100)")
        text = ENGINE_PRICE.read_text(encoding="utf-8")
        ENGINE_PRICE.write_text(text.replace("+= 5", "+= 21"), encoding="utf-8")
        scenario.commit()


class _Then:
    def it_listed_the_engine_line_at_column_zero_as_a_survivor(self, result: Result) -> None:
        assert isinstance(result, Graded), result
        assert [(found.file, found.line) for found in result.survivors] == [(ENGINE_PRICE, 3)]
        assert "+sum -= 21;" in result.survivors[0].diff


given = _Given()
then = _Then()
