import glob
import os
import re
import sys
from collections import defaultdict

EM_DASH = "\N{EM DASH}"
BOILERPLATE_HEADINGS = {"Steps To Complete", "What we covered", "What you'll get", "The result"}
HEADER = [
    "# Index",
    "",
    "Table of contents of `content/`: one line per note, "
    f"`path` {EM_DASH} title: section headings.",
    "",
]


def headings_or_bold_topics(s: str) -> list[str]:
    heads = [
        h.strip()
        for h in re.findall(r"^## (.+)$", s, re.M)
        if h.strip() not in BOILERPLATE_HEADINGS
    ]
    if not heads:
        heads = [h.strip() for h in re.findall(r"^### (.+)$", s, re.M)]
    if not heads:
        heads = [b.strip().rstrip(":") for b in re.findall(r"^- \*\*(.+?)\*\*", s, re.M)]
    return heads


def index_line(rel: str, s: str, path: str) -> str:
    t = re.search(r"^# (.+)$", s, re.M)
    title = t.group(1).strip() if t else os.path.basename(path)
    return f"- `{rel}` {EM_DASH} {title}: " + "; ".join(headings_or_bold_topics(s))


def main() -> None:
    root, out = sys.argv[1], sys.argv[2]
    groups: defaultdict[str, list[str]] = defaultdict(list)
    for path in sorted(glob.glob(os.path.join(root, "**", "*.md"), recursive=True)):
        rel = os.path.relpath(path, root)
        with open(path, encoding="utf-8") as f:
            s = f.read()
        groups[os.path.dirname(rel)].append(index_line(rel, s, path))
    lines = list(HEADER)
    for group in sorted(groups):
        lines += [f"## {group}", "", *groups[group], ""]
    with open(out, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))
    sys.stdout.write(f"wrote {out}\n")


if __name__ == "__main__":
    main()
