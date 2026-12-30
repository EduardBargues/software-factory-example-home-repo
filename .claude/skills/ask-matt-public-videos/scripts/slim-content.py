import glob
import os
import re
import sys
from collections.abc import Callable

LEFT_DOUBLE_QUOTE = "\N{LEFT DOUBLE QUOTATION MARK}"
ALREADY_WRAPPED_MIN_NEWLINES = 20
SENTENCE_BREAK = re.compile(r"(?<=[.?!])\s+(?=[\"'" + LEFT_DOUBLE_QUOTE + r"(]?[A-Z0-9])")


def lesson_slug(path: str) -> str:
    stem = os.path.splitext(os.path.basename(path))[0]
    return re.sub(r"-(problem|solution)$", "", re.sub(r"^\d+-", "", stem))


def has_solution_sibling(path: str) -> bool:
    siblings = glob.glob(os.path.join(os.path.dirname(path), "*.md"))
    return any(q != path and lesson_slug(q) == lesson_slug(path) for q in siblings)


def drop_checklist_duplicated_by_solution(s: str, path: str) -> str:
    if has_solution_sibling(path):
        s = re.sub(r"^## Steps To Complete\n[\s\S]*?(?=^## |\Z)", "", s, flags=re.M)
    return s


def drop_markdown_quizzes_from_earlier_slimming(s: str) -> str:
    return re.sub(r"^\*\*Quiz\*\*\n\n(?:- Q: .*\n(?:  A: .*\n)?)+", "", s, flags=re.M)


def keep_words_of_course_internal_links(s: str) -> str:
    return re.sub(r"(?<!!)\[([^\]]+)\]\(https?://(?:www\.)?aihero\.dev[^)]*\)", r"\1", s)


def slim_md(s: str, path: str) -> str:
    s = drop_checklist_duplicated_by_solution(s, path)
    s = re.sub(r"<Prerequisites[\s\S]*?</Prerequisites>\n*", "", s)
    s = re.sub(r"<CommitMap[\s\S]*?</CommitMap>\n*", "", s)
    s = re.sub(r"<Quiz>[\s\S]*?</Quiz>\n*", "", s)
    s = drop_markdown_quizzes_from_earlier_slimming(s)
    s = re.sub(
        r"!\[([^\]]*)\]\([^)]*\)", lambda m: f"[Image: {m.group(1)}]" if m.group(1) else "", s
    )
    s = keep_words_of_course_internal_links(s)
    s = re.sub(r"\n{3,}", "\n\n", s)
    return s.rstrip() + "\n"


def rewrap_txt(s: str, _path: str) -> str:
    if s.count("\n") > ALREADY_WRAPPED_MIN_NEWLINES:
        return s
    s = re.sub(r"\s+", " ", s).strip()
    if not s:
        return s
    parts = SENTENCE_BREAK.split(s)
    return "\n".join(parts) + "\n"


def is_note_that_copies_its_transcript(path: str) -> bool:
    txt = os.path.splitext(path)[0] + ".txt"
    if not os.path.exists(txt):
        return False
    with open(path, encoding="utf-8") as note, open(txt, encoding="utf-8") as transcript:
        return note.read().split() == transcript.read().split()


def slimmer_for(path: str) -> Callable[[str, str], str] | None:
    if path.endswith(".md"):
        return slim_md
    if path.endswith(".txt"):
        return rewrap_txt
    return None


def main() -> None:
    root = sys.argv[1]
    before = after = 0
    for path in glob.glob(os.path.join(root, "**", "*"), recursive=True):
        if path.endswith(".md") and is_note_that_copies_its_transcript(path):
            os.remove(path)
            sys.stdout.write(f"removed {path}: same text as its transcript\n")
            continue
        fn = slimmer_for(path)
        if fn is None:
            continue
        with open(path, encoding="utf-8") as f:
            s = f.read()
        new = fn(s, path)
        before += len(s)
        after += len(new)
        if new != s:
            with open(path, "w", encoding="utf-8") as f:
                f.write(new)
    saved = 100 * (before - after) / max(before, 1)
    sys.stdout.write(f"bytes before={before} after={after} saved={saved:.1f}%\n")


if __name__ == "__main__":
    main()
