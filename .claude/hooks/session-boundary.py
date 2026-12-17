#!/usr/bin/env python3 -I
"""UserPromptSubmit hook: once the context passes THRESHOLD tokens, remind the agent
that a new task belongs in a fresh session. Silent below the threshold.
Reads only the tail of the transcript, so cost stays flat as sessions grow."""
import json, os, sys

THRESHOLD = int(os.environ.get("SESSION_BOUNDARY_TOKENS", "120000"))
TAIL_BYTES = 200_000


def context_tokens(path):
    """Context size at the last main-thread assistant turn; 0 if a compaction came after it."""
    with open(path, "rb") as f:
        f.seek(0, os.SEEK_END)
        f.seek(max(0, f.tell() - TAIL_BYTES))
        lines = f.read().decode("utf-8", "replace").splitlines()
    for line in reversed(lines):
        try:
            e = json.loads(line)
        except ValueError:
            continue  # first line of the tail is usually cut mid-record
        if e.get("type") == "system" and e.get("subtype") == "compact_boundary":
            return 0
        if e.get("type") != "assistant" or e.get("isSidechain"):
            continue
        u = (e.get("message") or {}).get("usage") or {}
        t = u.get("input_tokens", 0) + u.get("cache_read_input_tokens", 0) + u.get("cache_creation_input_tokens", 0)
        if t:
            return t
    return 0


try:
    tokens = context_tokens(json.load(sys.stdin)["transcript_path"])
except Exception:
    sys.exit(0)  # never block a prompt because of this hook

if tokens >= THRESHOLD:
    print(json.dumps({"hookSpecificOutput": {
        "hookEventName": "UserPromptSubmit",
        "additionalContext": (
            f"Context is at {tokens // 1000}k tokens. Work on the current task continues here "
            "as normal, however long it runs. Only when this prompt starts a new task, recommend "
            "one move once, in a line: `/clear` and re-send if the earlier context is irrelevant or "
            "already captured in issues or docs; `/compact <next task>` if it matters and lives only "
            "in this conversation; `/handoff` if the work moves to another repo or agent. If you "
            "already recommended it this session, or the user chooses to stay, just do the work."),
    }}))
