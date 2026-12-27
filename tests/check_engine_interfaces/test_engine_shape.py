import pytest

from tests.check_engine_interfaces.dsl import CODE, given, then, when
from tests.workdir import Scenario

pytestmark = pytest.mark.xfail(strict=True, raises=NotImplementedError)

LOGIC = "an interface file holds only imports and re-exports; move this to a file behind it"
NO_CODE = (
    "there is no code behind this interface file; "
    "a deep module has at least one file with its logic in sandcastle/"
)


@pytest.mark.parametrize(
    "statement",
    [
        'import { run } from "./poll.ts";\nexport { run };',
        'import poll, { type Run as Poll } from "./poll.ts";\nexport { poll, type Poll };',
        'import type { Run } from "./poll.ts";\nexport type { Run };',
        'import * as poll from "./poll.ts";\nexport { poll as default };',
        'import "./poll.ts";',
        'import data from "./data.json" with { type: "json" };\nexport { data };',
        'export {\n  run,\n  type Run,\n} from "./poll.ts";',
        'export type { Run } from "./poll.ts";',
        'export * from "./poll.ts";',
        'export type * from "./poll.ts";',
        'export * as poll from "./poll.ts"',
    ],
)
def test_when_an_engine_interface_file_holds_only_imports_and_re_exports(
    scenario: Scenario, statement: str
) -> None:
    given.an_engine(scenario, files={"interface.ts": f"{statement}\n"})
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize(
    "statement",
    [
        "export const run = () => 1;",
        "export function run() {}",
        "export default run;",
        "export type Run = { task: string };",
        "export interface Run {}",
        "type Run = string;",
        "const { run } = poll;",
        'const poll = await import("./poll.ts");',
        'import("./poll.ts");',
        "run();",
        ";",
    ],
)
@pytest.mark.parametrize("interface", ["interface.ts", "task-skills/interface.ts"])
def test_when_an_engine_interface_file_holds_anything_else(
    scenario: Scenario, interface: str, statement: str
) -> None:
    text = f'export {{\n  other,\n}} from "node:fs";\n{statement}\nexport {{}};\n'
    given.an_engine(scenario, files={interface: text})
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, f"{interface}:4: {LOGIC}")


@pytest.mark.parametrize(
    "files",
    [
        {},
        {"task-skills/task-skills.ts": ""},
        {"task-skills/task-skills.ts": 'export { run } from "../poll.ts";\n'},
        {"task-skills/dsl.ts": CODE, "task-skills/tests/read.test.ts": CODE},
    ],
)
def test_when_an_engine_module_has_no_code_behind_its_interface(
    scenario: Scenario, files: dict[str, str]
) -> None:
    given.only_these_engine_files(
        scenario,
        files={"task-skills/interface.ts": 'export { run } from "../poll.ts";\n'} | files,
    )
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, f"task-skills/interface.ts:1: {NO_CODE}task-skills/")


def test_when_only_composition_roots_sit_beside_the_engine_interface(scenario: Scenario) -> None:
    given.only_these_engine_files(
        scenario,
        files={"interface.ts": "export {};\n", "local.ts": CODE, "tests/fakes/github.ts": CODE},
        composition_roots=["local.ts"],
    )
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, f"interface.ts:1: {NO_CODE}")
