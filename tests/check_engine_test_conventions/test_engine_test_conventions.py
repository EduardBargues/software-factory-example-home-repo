import pytest

from tests.check_engine_test_conventions.dsl import given, then, when
from tests.workdir import Scenario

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


def test_when_an_engine_test_follows_the_conventions(scenario: Scenario) -> None:
    given.an_engine(scenario, files={PATH: GOOD}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize(
    "call",
    [
        'test("retro posts a report", async () => ',
        'test("when", async () => ',
        'test("when ", async () => ',
        'test("whenever", async () => ',
        "test(name, async () => ",
        "test(`posts ${name}`, async () => ",
        'test.only("posts", async () => ',
        'test("posts", { skip: true }, async () => ',
    ],
)
def test_when_an_engine_test_name_does_not_start_with_when(scenario: Scenario, call: str) -> None:
    given.an_engine(scenario, files={PATH: f"{IMPORTS}{call}{BODY});\n"}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario, line=f"sandcastle/{PATH}:4: name the test with a literal: 'when <scenario>'"
    )


@pytest.mark.parametrize(
    ("step", "dsl"),
    [
        ("  const scenario = given.a_report();\n", "given"),
        ("  await when.retro_posts(scenario);\n", "when"),
        ("  then.the_ticket_was_filed(scenario);\n", "then"),
    ],
)
def test_when_an_engine_test_skips_part_of_the_scenario(
    scenario: Scenario, step: str, dsl: str
) -> None:
    given.an_engine(scenario, files={PATH: GOOD.replace(step, "")}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_reported_only(
        scenario, line=f"sandcastle/{PATH}:4: the test must use `{dsl}.` (given / when / then)"
    )


@pytest.mark.parametrize(
    "lookalike", ['"then.it_passed"', "/then.it_passed/", "promise.then.name", "then"]
)
def test_when_only_a_lookalike_stands_in_for_then(scenario: Scenario, lookalike: str) -> None:
    source = GOOD.replace("then.the_ticket_was_filed(scenario)", lookalike)
    given.an_engine(scenario, files={PATH: source}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=["the test must use `then.`"])


@pytest.mark.parametrize(
    ("assertion", "message"),
    [
        ("assert(scenario.done)", "assert through the `then` DSL, not a bare assert"),
        ("assert.equal(scenario.code, 0)", "assert through the `then` DSL, not a bare assert"),
        ("t.assert.ok(scenario.done)", "assert through the `then` DSL, not a bare assert"),
        ("gh.mock.callCount()", "assert through `then`, not a mock .callCount"),
        ("gh.mock?.calls[0]", "assert through `then`, not a mock .calls"),
        ("gh.mock!.calls[0]", "assert through `then`, not a mock .calls"),
        ("check({ posted: gh.mock.calls })", "assert through `then`, not a mock .calls"),
    ],
)
def test_when_an_engine_test_body_asserts_outside_then(
    scenario: Scenario, assertion: str, message: str
) -> None:
    source = GOOD.replace("\n});", f"\n  {assertion};\n}});")
    given.an_engine(scenario, files={PATH: source}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_reported_only(scenario, line=f"sandcastle/{PATH}:8: {message}")


@pytest.mark.parametrize(
    "call",
    [
        'it("posts", async () => ',
        'post("posts", async () => ',
        'runner("posts", async () => ',
        'nodeTest.test("posts", async () => ',
        'await t.test("posts", async () => ',
    ],
)
def test_when_a_badly_named_test_is_declared_under_another_name(
    scenario: Scenario, call: str
) -> None:
    source = (
        'import runner, { it, test as post } from "node:test";\n'
        'import * as nodeTest from "node:test";\n'
        f'import {{ given, when, then }} from "./dsl.ts";\n{call}{BODY});\n'
    )
    given.an_engine(scenario, files={PATH: source}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=[f"sandcastle/{PATH}:4: name the test"])


@pytest.mark.parametrize(
    "extra",
    [
        "test.beforeEach(() => {});",
        f'test.describe("posting", () => {{ test("when it posts", async () => {BODY}); }});',
        'const names = ["a"].map((it) => it.trim());',
        'const names = ["a"].map((it) => it("b"));',
    ],
)
def test_when_a_test_file_calls_more_than_tests(scenario: Scenario, extra: str) -> None:
    given.an_engine(scenario, files={PATH: f"{GOOD}{extra}\n"}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_scenario_matches_a_regular_expression(scenario: Scenario) -> None:
    source = GOOD.replace("a_report()", 'a_report(/["`(]/.test("posts"))')
    given.an_engine(scenario, files={PATH: source}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_passed(scenario)


@pytest.mark.parametrize(
    "argument",
    [
        "`see (${ticket})`, `see (${pr})`",
        "`${JSON.stringify({ ticket: 1 })} (`",
        "`${tickets.map((ticket) => { return `#${ticket}`; })}`",
        'tickets.filter((ticket) => /["(`]/.test(ticket))',
    ],
)
def test_when_a_scenario_holds_brackets_in_text(scenario: Scenario, argument: str) -> None:
    source = GOOD.replace("a_report()", f"a_report({argument})")
    given.an_engine(scenario, files={PATH: source}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_a_scenario_name_holds_brackets_in_text(scenario: Scenario) -> None:
    source = GOOD.replace('"when retro posts a report"', "`when retro posts (${label({ id: 1 })})`")
    given.an_engine(scenario, files={PATH: source}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_passed(scenario)


def test_when_brackets_in_text_precede_a_broken_rule(scenario: Scenario) -> None:
    source = GOOD.replace("a_report()", "a_report(`see (${ticket})`, `see (${pr})`)").replace(
        "then.the_ticket_was_filed(scenario)", "t.assert.ok(scenario.done)"
    )
    given.an_engine(scenario, files={PATH: f"{source}{GOOD}"}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_failed(
        scenario,
        saying=[
            f"sandcastle/{PATH}:4: the test must use `then.`",
            f"sandcastle/{PATH}:7: assert through the `then` DSL",
        ],
    )


@pytest.mark.parametrize(
    ("statement", "imported"),
    [
        ('import assert from "node:assert/strict";', "node:assert/strict"),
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
        ('import { fake } from "../fakes/github.ts";', "../fakes/github.ts"),
        ('import { helper } from "./helper.ts";', "./helper.ts"),
        ('import "../setup.ts";', "../setup.ts"),
        ('export * from "../parse.ts";', "../parse.ts"),
        ('const parse = await import("../parse.ts");', "../parse.ts"),
        ('const parse = require("../parse.ts");', "../parse.ts"),
        ("const parse = await import(`../parse.ts`);", "../parse.ts"),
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
    then.it_reported_only(
        scenario,
        line=f"sandcastle/{PATH}:1: import only node:test, a DSL in sandcastle/tests/retro/ and "
        f"sandcastle/{INTERFACE}, not '{imported}'",
    )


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
        line="sandcastle/task-skills/tests/a.test.ts:3: import only node:test, a DSL in "
        "sandcastle/task-skills/ and sandcastle/task-skills/interface.ts, "
        "not '../../interface.ts'",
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


def test_when_a_test_file_holds_no_scenario(scenario: Scenario) -> None:
    given.an_engine(scenario, files={PATH: "export const helper = 1;\n"}, interfaces=[INTERFACE])
    when.the_check_runs(scenario)
    then.it_failed(scenario, saying=[f"sandcastle/{PATH}:1: the file holds no scenario"])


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
        scenario, saying=["sandcastle/unmigrated-tests.json", "'new.test.ts'", "may only shrink"]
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
    then.it_failed(scenario, saying=["sandcastle/old.test.ts:2: name the test"])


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
