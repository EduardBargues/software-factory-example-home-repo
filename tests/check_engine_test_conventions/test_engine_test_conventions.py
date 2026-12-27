import pytest

from tests.check_engine_test_conventions.dsl import given, then, when
from tests.workdir import Outcome, Scenario

PATH = "tests/retro/posting.test.ts"
INTERFACE = "interface.ts"
IMPORTS = """\
import { test } from "node:test";
import { given, when, outcome as then } from "./dsl.ts";
import type { Report } from "../../interface.ts";
"""
BODY = """{
  const scenario = given.a_report();
  await when.retro_posts(scenario);
  then.the_ticket_was_filed(scenario);
}"""
GOOD = f'{IMPORTS}test("when retro posts a report", async () => {BODY});\n'


def refused_import(
    *,
    line: int,
    imported: str,
    path: str = PATH,
    dsl_folder: str = "tests/retro",
    interface: str = INTERFACE,
) -> str:
    return (
        f"sandcastle/{path}:{line}: import only node:test, node:assert, a DSL in "
        f"sandcastle/{dsl_folder}/, a fake in sandcastle/tests/fakes/ and "
        f"sandcastle/{interface}, not '{imported}'"
    )


def test_when_an_engine_test_follows_the_conventions(scenario: Scenario) -> None:
    given.an_engine(scenario, files={PATH: GOOD}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize("library", ["node:assert", "node:assert/strict"])
def test_plain_engine_test_passes(scenario: Scenario, library: str) -> None:
    source = f"""\
import {{ test }} from "node:test";
import assert from "{library}";
import {{ retro }} from "../../interface.ts";
import {{ github }} from "../fakes/github.ts";

test("posts a report", async (t) => {{
  const post = t.mock.fn(github);
  await retro(post);
  assert.equal(post.mock.callCount(), 1);
}});
"""
    given.an_engine(scenario, files={PATH: source}, interfaces=[INTERFACE])

    when.the_check_runs(scenario)

    assert scenario.outcome == Outcome(0, "")


@pytest.mark.parametrize(
    "text",
    [
        '/["`(]/.test("posts")',
        "`see (${ticket})`, `see (${pr})`",
        "`${JSON.stringify({ ticket: 1 })} (`",
        "`${tickets.map((ticket) => { return `#${ticket}`; })}`",
        'tickets.filter((ticket) => /["(`]/.test(ticket))',
    ],
)
def test_import_after_brackets_or_quotes_in_text_is_still_checked(
    scenario: Scenario, text: str
) -> None:
    source = f'{GOOD}label({text});\nconst parse = await import("../parse.ts");\n'
    given.an_engine(scenario, files={PATH: source}, interfaces=[INTERFACE])

    when.the_check_runs(scenario)

    then.it_reported_only(scenario, line=refused_import(line=10, imported="../parse.ts"))


def test_import_inside_nested_template_braces_is_still_checked(scenario: Scenario) -> None:
    source = GOOD + 'label(`${f(() => { g({}); return import("../parse.ts"); })}`);\n'
    given.an_engine(scenario, files={PATH: source}, interfaces=[INTERFACE])

    when.the_check_runs(scenario)

    then.it_reported_only(scenario, line=refused_import(line=9, imported="../parse.ts"))


@pytest.mark.parametrize(
    ("statement", "imported"),
    [
        ('import { tmpdir } from "node:os";', "node:os"),
        ('import { parse } from "../../parse.ts";', "../../parse.ts"),
        ('import type { Parsed } from "../../parse.ts";', "../../parse.ts"),
        (
            'import { post } from "../../use-cases/retro/retro.ts";',
            "../../use-cases/retro/retro.ts",
        ),
        ('import { post } from "../../retro/interface.ts";', "../../retro/interface.ts"),
        ('import { post } from "./interface.ts";', "./interface.ts"),
        ('import { given as g } from "../review/dsl.ts";', "../review/dsl.ts"),
        ('import { given as g } from "../dsl.ts";', "../dsl.ts"),
        ('import { github } from "../../adapters/github.ts";', "../../adapters/github.ts"),
        ('import { fake } from "../fakes/github/answers.ts";', "../fakes/github/answers.ts"),
        ('import { fake } from "./fakes/github.ts";', "./fakes/github.ts"),
        ('import { helper } from "./helper.ts";', "./helper.ts"),
        ('import "../setup.ts";', "../setup.ts"),
        ('export * from "../parse.ts";', "../parse.ts"),
        ('const parse = await import("../parse.ts");', "../parse.ts"),
        ('const parse = require("../parse.ts");', "../parse.ts"),
        ("const parse = await import(`../parse.ts`);", "`"),
        ("const parse = await import(path);", "path"),
    ],
)
def test_when_an_engine_test_imports_past_its_interface(
    scenario: Scenario, statement: str, imported: str
) -> None:
    given.an_engine(
        scenario,
        files={PATH: f"{statement}\n{GOOD}"},
        interfaces=[INTERFACE, "retro/interface.ts"],
    )
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, line=refused_import(line=1, imported=imported))


def test_when_a_large_use_case_nests_its_tests_and_names_its_dsl(scenario: Scenario) -> None:
    source = GOOD.replace('"./dsl.ts"', '"../posting-dsl.ts"').replace(
        "../../interface", "../../../interface"
    )
    given.an_engine(
        scenario, files={"tests/retro/posting/a.test.ts": source}, interfaces=[INTERFACE]
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_the_engine_holds_a_fake(scenario: Scenario) -> None:
    given.an_engine(
        scenario,
        files={PATH: GOOD, "tests/fakes/github.ts": "export const github = 1;\n"},
        interfaces=[INTERFACE],
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize("module", ["claude-settings", "task-skills"])
def test_when_a_module_waits_for_its_migration(scenario: Scenario, module: str) -> None:
    source = GOOD.replace('"./dsl.ts"', '"../dsl.ts"').replace("../../interface", "../interface")
    given.an_engine(
        scenario,
        files={f"{module}/tests/a.test.ts": source},
        interfaces=[f"{module}/interface.ts"],
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_module_waiting_for_its_migration_imports_past_its_interface(
    scenario: Scenario,
) -> None:
    source = GOOD.replace('"./dsl.ts"', '"../dsl.ts"')
    given.an_engine(
        scenario,
        files={"task-skills/tests/a.test.ts": source},
        interfaces=[INTERFACE, "task-skills/interface.ts"],
    )
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario,
        line=refused_import(
            line=3,
            imported="../../interface.ts",
            path="task-skills/tests/a.test.ts",
            dsl_folder="task-skills",
            interface="task-skills/interface.ts",
        ),
    )


def test_when_the_engine_has_no_interface_file(scenario: Scenario) -> None:
    given.an_engine(
        scenario, files={PATH: GOOD, "use-cases/retro/retro.ts": "export {};\n"}, interfaces=[]
    )
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario,
        line=f"sandcastle/{PATH}:1: there is no interface file; add sandcastle/{INTERFACE}",
    )


def test_when_the_interface_file_is_left_out_of_the_commit(scenario: Scenario) -> None:
    given.an_engine(scenario, files={PATH: GOOD}, interfaces=[])
    given.an_unstaged_file(scenario, path=INTERFACE)
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=[f"there is no interface file; add sandcastle/{INTERFACE}"])


@pytest.mark.parametrize(
    "path",
    [
        "posting.test.ts",
        "tests/a.test.ts",
        "tests/fakes/github.test.ts",
        "use-cases/retro/posting.test.ts",
        "retro/tests/posting.test.ts",
    ],
)
def test_when_an_engine_test_lives_outside_a_use_case(scenario: Scenario, path: str) -> None:
    given.an_engine(scenario, files={path: GOOD}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_failed(
        scenario, saying=[f"sandcastle/{path}:1: move the test to sandcastle/tests/<use case>/"]
    )


@pytest.mark.parametrize(
    "path",
    [
        "use-cases/retro/posting-test.ts",
        "tests/retro/test/posting.ts",
        "test-a.ts",
        "use-cases/retro/a.test.mts",
        "tests/retro/a.test.mts",
        "tests/retro/posting.ts",
    ],
)
def test_when_an_engine_test_file_is_misnamed(scenario: Scenario, path: str) -> None:
    given.an_engine(scenario, files={path: GOOD}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=[f"sandcastle/{path}:1: name the test file"])


def test_when_a_tests_folder_holds_recorded_data(scenario: Scenario) -> None:
    given.an_engine(
        scenario, files={PATH: GOOD, "tests/retro/report.json": "{}\n"}, interfaces=[INTERFACE]
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_test_file_cannot_be_read_as_typescript(scenario: Scenario) -> None:
    given.an_engine(scenario, files={PATH: f'{GOOD}const a = "open;\n'}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=[f"sandcastle/{PATH}:9: the check can't read this line"])


OLD = """\
import { test } from "node:test"; import assert from "node:assert";
test("parses", () => { assert(1); });
"""


def test_when_a_test_file_is_on_the_ratchet_list(scenario: Scenario) -> None:
    given.an_engine(
        scenario,
        files={"old.test.ts": OLD, PATH: GOOD},
        interfaces=[INTERFACE],
        unmigrated=["old.test.ts"],
    )
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_commit_adds_a_file_to_the_ratchet_list(scenario: Scenario) -> None:
    given.an_engine(scenario, files={"old.test.ts": OLD}, interfaces=[], unmigrated=["old.test.ts"])
    given.a_staged_file(scenario, path="new.test.ts", text=OLD)
    given.a_staged_ratchet_list(scenario, files=["old.test.ts", "new.test.ts"])
    when.the_check_runs(scenario)
    then.it_failed(
        scenario,
        saying=[
            "sandcastle/unmigrated-tests.json",
            "'new.test.ts'",
            "may only shrink; put the test in sandcastle/tests/<use case>/",
        ],
    )


def test_when_a_commit_swaps_a_ratchet_list_entry(scenario: Scenario) -> None:
    given.an_engine(scenario, files={"old.test.ts": OLD}, interfaces=[], unmigrated=["old.test.ts"])
    given.a_staged_deletion(scenario, path="old.test.ts")
    given.a_staged_file(scenario, path="new.test.ts", text=OLD)
    given.a_staged_ratchet_list(scenario, files=["new.test.ts"])
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["'new.test.ts'", "may only shrink"])


def test_when_a_branch_added_to_the_ratchet_list_in_an_earlier_commit(scenario: Scenario) -> None:
    given.an_engine(
        scenario,
        files={"old.test.ts": OLD, "b.test.ts": OLD},
        interfaces=[],
        unmigrated=["old.test.ts"],
    )
    given.a_feature_branch_with_the_ratchet_list(scenario, files=["old.test.ts", "b.test.ts"])
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["'b.test.ts'", "may only shrink"])


def test_when_a_commit_migrates_a_file_off_the_ratchet_list(scenario: Scenario) -> None:
    given.an_engine(
        scenario,
        files={"old.test.ts": OLD, "b.test.ts": OLD},
        interfaces=[INTERFACE],
        unmigrated=["old.test.ts", "b.test.ts"],
    )
    given.a_staged_deletion(scenario, path="old.test.ts")
    given.a_staged_file(scenario, path=PATH, text=GOOD)
    given.a_staged_ratchet_list(scenario, files=["b.test.ts"])
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_file_leaves_the_ratchet_list_unmigrated(scenario: Scenario) -> None:
    given.an_engine(scenario, files={"old.test.ts": OLD}, interfaces=[], unmigrated=["old.test.ts"])
    given.a_staged_ratchet_list(scenario, files=[])
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["sandcastle/old.test.ts:1: move the test"])


def test_when_a_listed_file_is_deleted_but_stays_listed(scenario: Scenario) -> None:
    given.an_engine(scenario, files={"old.test.ts": OLD}, interfaces=[], unmigrated=["old.test.ts"])
    given.a_staged_deletion(scenario, path="old.test.ts")
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["'old.test.ts' is gone", "remove it from"])


def test_when_the_ratchet_list_is_deleted(scenario: Scenario) -> None:
    given.an_engine(scenario, files={PATH: GOOD}, interfaces=[INTERFACE])
    given.a_deleted_ratchet_list(scenario)
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["sandcastle/unmigrated-tests.json is missing", "Restore it"])


@pytest.mark.parametrize("text", ['["a.test.ts"]', '{"files": null}', '{"files": [1]}'])
def test_when_the_ratchet_list_has_another_format(scenario: Scenario, text: str) -> None:
    given.an_engine(scenario, files={PATH: GOOD}, interfaces=[INTERFACE])
    given.a_ratchet_list_reading(scenario, text=text)
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["sandcastle/unmigrated-tests.json must be"])


def test_when_the_ratchet_list_is_first_committed(scenario: Scenario) -> None:
    given.an_engine_without_a_ratchet_list(scenario, files={"old.test.ts": OLD})
    given.a_staged_ratchet_list(scenario, files=["old.test.ts"])
    when.the_check_runs(scenario)
    then.it_passed(scenario)
