import pytest

from tests.run_agent_dsl import given, then, when

FAKE_TOKEN = "sk-ant-api03-Fake_Token-123"


def test_when_a_review_runs_its_steps_are_logged_in_order() -> None:
    stream = given.a_stream()
    given.the_agent_said(stream, "Reviewing the branch.\n\nFirst the skill.")
    given.the_agent_called(stream, "t1", "Skill", {"skill": "code-review"})
    given.the_tool_returned(stream, "t1", "skill body")
    given.the_agent_called(
        stream, "t2", "Agent", {"subagent_type": "general-purpose", "description": "Standards"}
    )
    given.the_agent_called(stream, "t3", "Read", {"file_path": "a.py"}, parent="t2")
    given.the_tool_returned(stream, "t3", "file body", error=True, parent="t2")
    given.the_tool_returned(stream, "t2", "standards report")
    given.the_run_ended(stream, num_turns=3, duration_ms=12500, total_cost_usd=0.01234)
    when.the_log_is_formatted(stream)
    then.the_log_reads(
        stream,
        [
            "· Reviewing the branch.",
            "· First the skill.",
            "→ Skill(code-review)",
            "← Skill ok",
            "→ Agent(general-purpose: Standards)",
            "  │ → Read(a.py)",
            "  │ ← Read error",
            "← Agent ok",
            "■ done: success, 3 turns, 12s, cost $0.0123",
        ],
    )


def test_when_a_tool_input_holds_a_token_it_is_redacted() -> None:
    stream = given.a_stream()
    given.the_agent_called(stream, "t1", "Bash", {"command": f"curl -H 'x-api-key: {FAKE_TOKEN}'"})
    when.the_log_is_formatted(stream)
    then.the_log_reads(stream, ["→ Bash(curl -H 'x-api-key: <redacted>')"])


def test_when_a_tool_returns_its_result_is_not_logged() -> None:
    stream = given.a_stream()
    given.the_agent_called(stream, "t1", "Read", {"file_path": "secrets.txt"})
    given.the_tool_returned(stream, "t1", "the full file contents")
    when.the_log_is_formatted(stream)
    then.the_log_omits(stream, "the full file contents")


def test_when_the_stream_holds_a_non_json_line_it_is_skipped() -> None:
    stream = given.a_stream()
    given.a_non_json_line(stream)
    given.the_agent_said(stream, "still here")
    when.the_log_is_formatted(stream)
    then.the_log_reads(stream, ["· still here"])


@pytest.mark.parametrize(
    ("structured", "response"),
    [(False, "the final answer"), (True, '{"verdict":"approve"}')],
)
def test_when_the_run_ends_the_response_matches_the_old_output(
    structured: bool, response: str
) -> None:
    stream = given.a_stream()
    given.the_agent_said(stream, "thinking aloud")
    given.the_run_ended(stream, result="the final answer", structured_output={"verdict": "approve"})
    when.the_response_is_read(stream, structured=structured)
    then.the_response_is(stream, response)


@pytest.mark.parametrize(
    ("structured", "ended", "error"),
    [
        (True, True, "no structured output"),
        (False, False, "no result event"),
    ],
)
def test_when_the_response_is_missing_reading_fails(
    structured: bool, ended: bool, error: str
) -> None:
    stream = given.a_stream()
    if ended:
        given.the_run_ended(stream, result="text only")
    when.the_response_is_read(stream, structured=structured)
    then.reading_failed(stream, saying=error)
