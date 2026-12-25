import pytest

from tests.run_agent_stream.dsl import given, then, when

FAKE_TOKEN = "sk-ant-api03-Fake_Token-123"


def test_when_a_review_runs_its_steps_are_logged_in_order() -> None:
    stream = given.a_stream()
    given.the_agent_will_say(stream, "Reviewing the branch.\n\nFirst the skill.")
    given.the_agent_will_call(stream, "t1", "Skill", {"skill": "code-review"})
    given.the_tool_will_return(stream, "t1", "skill body")
    given.the_agent_will_call(
        stream, "t2", "Agent", {"subagent_type": "general-purpose", "description": "Standards"}
    )
    given.the_agent_will_call(stream, "t3", "Read", {"file_path": "a.py"}, parent="t2")
    given.the_tool_will_return(stream, "t3", "file body", error=True, parent="t2")
    given.the_tool_will_return(stream, "t2", "standards report")
    given.the_run_will_end(stream, num_turns=3, duration_ms=12500, total_cost_usd=0.01234)
    when.the_log_is_formatted(stream)
    then.the_log_was(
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
    given.the_agent_will_call(
        stream, "t1", "Bash", {"command": f"curl -H 'x-api-key: {FAKE_TOKEN}'"}
    )
    when.the_log_is_formatted(stream)
    then.the_log_was(stream, ["→ Bash(curl -H 'x-api-key: <redacted>')"])


def test_when_a_tool_returns_its_result_is_not_logged() -> None:
    stream = given.a_stream()
    given.the_agent_will_call(stream, "t1", "Read", {"file_path": "secrets.txt"})
    given.the_tool_will_return(stream, "t1", "the full file contents")
    when.the_log_is_formatted(stream)
    then.the_log_omitted(stream, "the full file contents")


def test_when_the_stream_holds_a_non_json_line_it_is_skipped() -> None:
    stream = given.a_stream()
    given.a_non_json_line(stream)
    given.the_agent_will_say(stream, "still here")
    when.the_log_is_formatted(stream)
    then.the_log_was(stream, ["· still here"])


@pytest.mark.parametrize(
    ("structured", "response"),
    [(False, "the final answer"), (True, '{"verdict":"approve"}')],
)
def test_when_the_run_ends_the_response_is_its_final_result_or_structured_output(
    structured: bool, response: str
) -> None:
    stream = given.a_stream()
    given.the_agent_will_say(stream, "thinking aloud")
    given.the_run_will_end(
        stream, result="the final answer", structured_output={"verdict": "approve"}
    )
    when.the_response_is_read(stream, structured=structured)
    then.the_response_was(stream, response)


def test_when_no_result_event_arrives_reading_fails() -> None:
    stream = given.a_stream()
    given.the_agent_will_say(stream, "cut off")
    when.the_response_is_read(stream, structured=False)
    then.reading_failed(stream, saying="no result event")


def test_when_a_structured_run_ends_without_structured_output_reading_fails() -> None:
    stream = given.a_stream()
    given.the_run_will_end(stream, result="text only")
    when.the_response_is_read(stream, structured=True)
    then.reading_failed(stream, saying="no structured output")


def test_when_an_event_cannot_be_rendered_the_log_carries_on() -> None:
    stream = given.a_stream()
    given.the_agent_will_call(stream, "t1", "Grep", {"pattern": "x", "path": 5})
    given.an_event(stream, {"type": "assistant", "message": {"content": [{"type": "text"}]}})
    given.the_agent_will_say(stream, "still here")
    when.the_log_is_formatted(stream)
    then.the_log_was(
        stream,
        ["⚠ unreadable assistant event", "⚠ unreadable assistant event", "· still here"],
    )
