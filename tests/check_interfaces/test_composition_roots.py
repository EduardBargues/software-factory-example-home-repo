import pytest

from tests.check_interfaces.dsl import given, then, when
from tests.workdir import Scenario

DECISION = "a composition root only wires dependencies; move this decision behind an interface file"


@pytest.mark.parametrize(
    ("statement", "line"),
    [
        ("if TOKEN:\n    run()", 3),
        ("limit = 3 if TOKEN else 5", 3),
        ("for order in ORDERS:\n    run(order)", 3),
        ("async def main():\n    async for order in ORDERS: ...", 4),
        ("while True:\n    run()", 3),
        ("try:\n    run()\nfinally:\n    stop()", 3),
        ("try:\n    run()\nexcept* ValueError:\n    stop()", 3),
        ("match TOKEN:\n    case _: ...", 3),
        ("names = [order.name for order in ORDERS]", 3),
        ("names = {order.name for order in ORDERS}", 3),
        ("names = {order.name: order for order in ORDERS}", 3),
        ("run(order.name for order in ORDERS)", 3),
        ('token = TOKEN or ""', 3),
        ("ready = TOKEN and ORDERS", 3),
    ],
)
def test_when_a_composition_root_makes_a_decision(
    scenario: Scenario, statement: str, line: int
) -> None:
    given.a_repo(scenario, files={"pkg/__main__.py": f"import json\n\n{statement}\n"})
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, f"pkg/__main__.py:{line}: {DECISION}")


@pytest.mark.parametrize("guard", ["", 'if __name__ == "__main__":\n    '])
def test_when_a_composition_root_only_wires(scenario: Scenario, guard: str) -> None:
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
def test_when_a_composition_root_adds_a_decision_to_its_guard(
    scenario: Scenario, text: str, lines: tuple[int, ...]
) -> None:
    given.a_repo(scenario, files={"pkg/__main__.py": text})
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, *(f"pkg/__main__.py:{line}: {DECISION}" for line in lines))


def test_when_a_composition_root_makes_several_decisions(scenario: Scenario) -> None:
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


def test_when_a_script_not_named_main_makes_decisions(
    scenario: Scenario,
) -> None:
    given.a_repo(
        scenario,
        files={"tools/hook.py": 'if __name__ == "__main__":\n    if TOKEN:\n        run()\n'},
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)
