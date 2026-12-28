import pytest

from tests.check_interfaces.dsl import given, then, when
from tests.workdir import Scenario

DECISION = (
    "an entry point only wires dependencies together; move this decision behind an interface file"
)


@pytest.mark.parametrize(
    "statement",
    [
        "if TOKEN:\n    run()",
        "limit = 3 if TOKEN else 5",
        "for order in ORDERS:\n    run(order)",
        "async def main():\n    async for order in ORDERS: ...",
        "while True:\n    run()",
        "try:\n    run()\nfinally:\n    stop()",
        "try:\n    run()\nexcept* ValueError:\n    stop()",
        "match TOKEN:\n    case _: ...",
        "names = [order.name for order in ORDERS]",
        "names = {order.name for order in ORDERS}",
        "names = {order.name: order for order in ORDERS}",
        "run(order.name for order in ORDERS)",
        'token = TOKEN or ""',
        "ready = TOKEN and ORDERS",
    ],
)
def test_when_an_entry_point_makes_a_decision(scenario: Scenario, statement: str) -> None:
    given.a_repo(scenario, files={"pkg/__main__.py": f"import json\n\n{statement}\n"})
    when.the_check_runs(scenario)
    line = 4 if "async for" in statement else 3
    then.it_reported_only(scenario, f"pkg/__main__.py:{line}: {DECISION}")


@pytest.mark.parametrize("guard", ["", 'if __name__ == "__main__":\n    '])
def test_when_an_entry_point_only_wires(scenario: Scenario, guard: str) -> None:
    given.a_repo(
        scenario,
        files={
            "pkg/__main__.py": (
                "import os\n\n"
                "def main() -> None:\n"
                '    token = os.environ["TOKEN"]\n'
                "    with connect(token) as client:\n"
                "        serve(client, lambda order: run(client, order))\n\n"
                f"{guard}main()\n"
            )
        },
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize(
    ("text", "lines"),
    [
        ('if __name__ == "__main__":\n    if TOKEN:\n        run()\n', (2,)),
        ('if __name__ == "__main__":\n    run()\nelif TOKEN:\n    stop()\n', (1, 3)),
        ('if __name__ == "__main__":\n    run()\nelse:\n    stop()\n', (1,)),
        ('if __name__ != "__main__":\n    run()\n', (1,)),
        ('if __name__ == "other":\n    run()\n', (1,)),
        ('if __name__ == "__main__" and TOKEN:\n    run()\n', (1,)),
        ('def main():\n    if __name__ == "__main__":\n        run()\n', (2,)),
    ],
)
def test_when_an_entry_point_adds_a_decision_to_its_guard(
    scenario: Scenario, text: str, lines: tuple[int, ...]
) -> None:
    given.a_repo(scenario, files={"pkg/__main__.py": text})
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, *(f"pkg/__main__.py:{line}: {DECISION}" for line in lines))


def test_when_an_entry_point_makes_several_decisions(scenario: Scenario) -> None:
    given.a_repo(
        scenario,
        files={
            "pkg/__main__.py": (
                "def main():\n    while True:\n        run(A or B)\n\nlimit = 3 if A or B else 5\n"
            )
        },
    )
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, *(f"pkg/__main__.py:{line}: {DECISION}" for line in (2, 3, 5)))


def test_when_a_script_that_is_not_an_entry_point_file_makes_decisions(
    scenario: Scenario,
) -> None:
    given.a_repo(
        scenario,
        files={"tools/hook.py": 'if __name__ == "__main__":\n    if TOKEN:\n        run()\n'},
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)
