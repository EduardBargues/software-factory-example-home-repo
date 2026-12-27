import pytest

from tests.check_engine_interfaces.dsl import given, then, when
from tests.workdir import Scenario

pytestmark = pytest.mark.xfail(strict=True, raises=NotImplementedError)

ENGINE_INTERFACE = "enter the engine only through sandcastle/interface.ts"
INDEPENDENT = "a use case never imports another use case"
THIN = "an adapter never imports a use case"


@pytest.mark.parametrize(
    ("path", "target"),
    [
        ("retro-cli.ts", "./use-cases/retro/retro.ts"),
        ("local.ts", "./adapters/github.ts"),
        ("cloud.ts", "./common/settings.ts"),
        ("tests/retro/dsl.ts", "../../use-cases/retro/retro.ts"),
        ("use-cases/retro/retro.test.ts", "./retro.ts"),
        ("task-skills/task-skills.ts", "../use-cases/retro/retro.ts"),
    ],
)
def test_when_code_outside_the_engine_imports_past_its_interface(
    scenario: Scenario, path: str, target: str
) -> None:
    given.an_engine(scenario, files={path: f'import {{ run }} from "{target}";\nrun();\n'})
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, f"{path}:1: {ENGINE_INTERFACE}, not '{target}'")


@pytest.mark.parametrize(
    "statement",
    [
        'import type { Run } from "./use-cases/retro/retro.ts";',
        'import "./use-cases/retro/retro.ts";',
        'export * from "./use-cases/retro/retro.ts";',
        'const late = await import("./use-cases/retro/retro.ts");',
        'import { run } from "./tests/../use-cases/retro/retro.ts";',
    ],
)
def test_when_an_import_past_the_interface_is_written_another_way(
    scenario: Scenario, statement: str
) -> None:
    given.an_engine(scenario, files={"local.ts": f"{statement}\n"})
    when.the_check_runs(scenario)
    target = statement.split('"')[1]
    then.it_reported_only(scenario, f"local.ts:1: {ENGINE_INTERFACE}, not '{target}'")


@pytest.mark.parametrize(
    ("path", "target"),
    [
        ("local.ts", "./interface.ts"),
        ("tests/retro/dsl.ts", "../../interface.ts"),
        ("task-skills-cli.ts", "./task-skills/interface.ts"),
        ("use-cases/explore/explore.ts", "../../task-skills/interface.ts"),
        ("task-skills/dsl.ts", "./interface.ts"),
        ("task-skills/tests/read.test.ts", "../dsl.ts"),
        ("use-cases/retro/retro.ts", "./file.ts"),
        ("use-cases/retro/steps/post.ts", "../file.ts"),
        ("task-skills/reader.ts", "./task-skills.ts"),
        ("use-cases/explore/explore.ts", "../../adapters/github.ts"),
        ("use-cases/explore/explore.ts", "../../common/settings.ts"),
        ("adapters/github.ts", "../common/settings.ts"),
        ("tests/retro/dsl.ts", "../fakes/github.ts"),
        ("tests/retro/filing-dsl.ts", "../fakes/github.ts"),
        ("tests/fakes/claude.ts", "./github.ts"),
        ("poll.ts", "node:fs"),
    ],
)
def test_when_an_import_follows_the_rules(scenario: Scenario, path: str, target: str) -> None:
    given.an_engine(scenario, files={path: f'import {{ run }} from "{target}";\nrun();\n'})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize(
    "path", ["run-poll.ts", "use-cases/retro/retro.ts", "adapters/github.ts", "tests/poll/dsl.ts"]
)
def test_when_an_import_names_a_file_not_yet_migrated(scenario: Scenario, path: str) -> None:
    target = "../" * path.count("/") + "poll.ts"
    text = f'import {{ run }} from "./{target}";\nrun();\n'
    given.an_engine(scenario, files={path: text})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize(
    ("path", "target", "rule"),
    [
        ("use-cases/explore/explore.ts", "../retro/retro.ts", INDEPENDENT),
        ("use-cases/explore/steps/post.ts", "../../retro/file.ts", INDEPENDENT),
        ("use-cases/shared.ts", "./retro/retro.ts", INDEPENDENT),
        ("use-cases/explore/explore.ts", "../../interface.ts", INDEPENDENT),
        ("adapters/github.ts", "./claude.ts", "an adapter never imports another adapter"),
        (
            "adapters/github.ts",
            "../use-cases/retro/retro.ts",
            "an adapter never imports a use case",
        ),
        ("adapters/github.ts", "../interface.ts", THIN),
        ("common/settings.ts", "../use-cases/retro/retro.ts", "common never imports a use case"),
        ("common/settings.ts", "../interface.ts", "common never imports a use case"),
    ],
)
def test_when_a_file_behind_the_interface_imports_what_it_must_not_know(
    scenario: Scenario, path: str, target: str, rule: str
) -> None:
    given.an_engine(scenario, files={path: f'import {{ run }} from "{target}";\nrun();\n'})
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, f"{path}:1: {rule}, so not '{target}'")


@pytest.mark.parametrize(
    ("path", "target"),
    [
        ("task-skills-cli.ts", "./task-skills/task-skills.ts"),
        ("use-cases/explore/explore.ts", "../../task-skills/task-skills.ts"),
        ("task-skills/dsl.ts", "./task-skills.ts"),
        ("task-skills/tests/read.test.ts", "../task-skills.ts"),
    ],
)
def test_when_code_imports_past_the_interface_of_a_module_with_its_own(
    scenario: Scenario, path: str, target: str
) -> None:
    given.an_engine(scenario, files={path: f'import {{ run }} from "{target}";\nrun();\n'})
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario,
        f"{path}:1: import the deep module only through sandcastle/task-skills/interface.ts, "
        f"not '{target}'",
    )


@pytest.mark.parametrize(
    "path", ["poll.ts", "use-cases/retro/file.ts", "tests/retro/filing.test.ts", "poll.test.ts"]
)
def test_when_anything_but_a_dsl_imports_a_fake(scenario: Scenario, path: str) -> None:
    target = "./" + "../" * path.count("/") + "tests/fakes/github.ts"
    text = f'import {{ run }} from "{target}";\nrun();\n'
    given.an_engine(scenario, files={path: text})
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, f"{path}:1: only a DSL may import a fake, not '{target}'")


def test_when_the_check_cannot_read_a_line(scenario: Scenario) -> None:
    given.an_engine(scenario, files={"poll.ts": "export const run = 1;\n\\\n"})
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, "poll.ts:2: the check can't read this line")
