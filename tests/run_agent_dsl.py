import json
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

ACTION = Path(__file__).resolve().parent.parent / ".github" / "actions" / "run-agent"
JsonValue = str | int | float | bool | None | list["JsonValue"] | dict[str, "JsonValue"]
Event = dict[str, JsonValue]


@dataclass
class Stream:
    lines: list[str] = field(default_factory=list)
    code: int = 0
    output: str = ""
    error: str = ""

    def add(self, *events: Event) -> None:
        self.lines.extend(json.dumps(event) for event in events)

    def run(self, filter_name: str, *args: str) -> None:
        done = subprocess.run(
            ["jq", "-n", "-R", "-r", *args, "-f", str(ACTION / filter_name)],
            input="\n".join(self.lines) + "\n",
            capture_output=True,
            text=True,
            check=False,
        )
        self.code, self.output, self.error = done.returncode, done.stdout, done.stderr


def tool_use(tool_id: str, name: str, tool_input: Event, parent: str | None = None) -> Event:
    block: Event = {"type": "tool_use", "id": tool_id, "name": name, "input": tool_input}
    return {"type": "assistant", "message": {"content": [block]}, "parent_tool_use_id": parent}


def tool_result(
    tool_id: str, content: str, *, error: bool = False, parent: str | None = None
) -> Event:
    block: Event = {
        "type": "tool_result",
        "tool_use_id": tool_id,
        "content": content,
        "is_error": error,
    }
    return {"type": "user", "message": {"content": [block]}, "parent_tool_use_id": parent}


class _Given:
    def a_stream(self) -> Stream:
        return Stream()

    def the_agent_said(self, stream: Stream, text: str) -> None:
        stream.add({"type": "assistant", "message": {"content": [{"type": "text", "text": text}]}})

    def the_agent_called(
        self,
        stream: Stream,
        tool_id: str,
        name: str,
        tool_input: Event,
        *,
        parent: str | None = None,
    ) -> None:
        stream.add(tool_use(tool_id, name, tool_input, parent))

    def the_tool_returned(
        self,
        stream: Stream,
        tool_id: str,
        content: str,
        *,
        error: bool = False,
        parent: str | None = None,
    ) -> None:
        stream.add(tool_result(tool_id, content, error=error, parent=parent))

    def a_non_json_line(self, stream: Stream) -> None:
        stream.lines.append("not json")

    def the_run_ended(self, stream: Stream, **fields: JsonValue) -> None:
        stream.add({"type": "result", "subtype": "success", "is_error": False, **fields})


class _When:
    def the_log_is_formatted(self, stream: Stream) -> None:
        stream.run("stream-log.jq", "--unbuffered")

    def the_response_is_read(self, stream: Stream, *, structured: bool) -> None:
        stream.run("stream-result.jq", "--argjson", "structured", json.dumps(structured))


class _Then:
    def the_log_reads(self, stream: Stream, lines: list[str]) -> None:
        assert stream.code == 0, stream.error
        assert stream.output.splitlines() == lines, stream.output

    def the_log_omits(self, stream: Stream, text: str) -> None:
        assert text not in stream.output, stream.output

    def the_response_is(self, stream: Stream, text: str) -> None:
        assert stream.code == 0, stream.error
        assert stream.output.rstrip("\n") == text, stream.output

    def reading_failed(self, stream: Stream, *, saying: str) -> None:
        assert stream.code != 0, stream.output
        assert saying in stream.error, stream.error


given = _Given()
when = _When()
then = _Then()
