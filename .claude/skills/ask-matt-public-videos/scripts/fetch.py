import json
import os
import re
import subprocess
import sys
from typing import Any

SKILL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(SKILL, ".raw")
VIDEOS = os.path.join(SKILL, "content", "videos")
SCRIPTS = os.path.join(SKILL, "scripts")
YYYYMMDD_LENGTH = 8
WORDS_PER_MIN_SENTENCE_MARK = 100
UNPUNCTUATED_LINE_WORDS = 20


def wanted_ids() -> list[str]:
    with open(os.path.join(SKILL, "videos.txt"), encoding="utf-8") as f:
        return [line.strip() for line in f if line.strip() and not line.startswith("#")]


def download(ids: list[str]) -> None:
    os.makedirs(RAW, exist_ok=True)
    batch = os.path.join(RAW, "batch.txt")
    with open(batch, "w", encoding="utf-8") as f:
        f.write("".join(f"https://www.youtube.com/watch?v={i}\n" for i in ids))
    subprocess.run(
        [
            "yt-dlp",
            "-t",
            "sleep",
            "--skip-download",
            "--ignore-errors",
            "--download-archive",
            os.path.join(RAW, "done.txt"),
            "--force-write-archive",
            "--write-info-json",
            "--no-write-playlist-metafiles",
            "--write-subs",
            "--write-auto-subs",
            "--sub-langs",
            "en,en-US,en-GB,en-orig",
            "--sub-format",
            "vtt",
            "-o",
            os.path.join(RAW, "%(id)s.%(ext)s"),
            "-a",
            batch,
        ],
        check=False,
    )


def slug(title: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")
    return s[:60].rstrip("-")


def pick_vtt_human_captions_first(vid: str, info: dict[str, Any]) -> tuple[str | None, str | None]:
    manual = info.get("subtitles") or {}
    for lang in ("en", "en-US", "en-GB"):
        path = os.path.join(RAW, f"{vid}.{lang}.vtt")
        if lang in manual and os.path.exists(path):
            return path, "manual captions"
    for lang in ("en-orig", "en"):
        path = os.path.join(RAW, f"{vid}.{lang}.vtt")
        if os.path.exists(path):
            return path, "auto-generated captions (names and jargon may be mistranscribed)"
    return None, None


def append_unless_rolling_repeat(out: list[str], ln: str) -> None:
    if ln and (not out or out[-1] != ln):
        out.append(ln)


def vtt_to_text(path: str) -> str:
    out = []
    with open(path, encoding="utf-8") as f:
        for ln in f.read().splitlines():
            if ln.startswith(("WEBVTT", "Kind:", "Language:")) or "-->" in ln:
                continue
            append_unless_rolling_repeat(out, re.sub(r"<[^>]+>", "", ln).strip())
    text = re.sub(r"\s+", " ", " ".join(out)).strip()
    words = text.split(" ")
    if len(re.findall(r"[.?!]", text)) < len(words) / WORDS_PER_MIN_SENTENCE_MARK:
        return wrap_unpunctuated_for_chunking(words)
    return text + "\n"


def wrap_unpunctuated_for_chunking(words: list[str]) -> str:
    step = UNPUNCTUATED_LINE_WORDS
    return "\n".join(" ".join(words[i : i + step]) for i in range(0, len(words), step)) + "\n"


def notes(info: dict[str, Any], source: str) -> str:
    date = info.get("upload_date") or ""
    date = f"{date[:4]}-{date[4:6]}-{date[6:]}" if len(date) == YYYYMMDD_LENGTH else "unknown"
    lines = [
        f"# {info['title']}",
        "",
        f"- URL: https://www.youtube.com/watch?v={info['id']}",
        f"- Uploaded: {date}",
        f"- Duration: {info.get('duration_string', '?')}",
        f"- Transcript: `transcript.txt`, from {source}",
        "",
    ]
    chapters = info.get("chapters") or []
    if chapters:
        lines += ["## Chapters", ""]
        for c in chapters:
            t = int(c["start_time"])
            lines.append(f"- {t // 3600}:{t % 3600 // 60:02d}:{t % 60:02d} {c['title']}")
        lines.append("")
    desc = opening_paragraph_without_links(info)
    if desc:
        lines += ["## Description", "", desc, ""]
    return "\n".join(lines)


def opening_paragraph_without_links(info: dict[str, Any]) -> str:
    desc: str = (info.get("description") or "").strip().split("\n\n")[0]
    return "" if "http" in desc else desc


def forget_archived_id_without_captions(vid: str) -> None:
    done = os.path.join(RAW, "done.txt")
    with open(done, encoding="utf-8") as f:
        keep = [line for line in f if line.split()[-1:] != [vid]]
    with open(done, "w", encoding="utf-8") as f:
        f.writelines(keep)


def build(ids: list[str]) -> list[str]:
    missing = []
    for vid in ids:
        info_path = os.path.join(RAW, f"{vid}.info.json")
        if not os.path.exists(info_path):
            missing.append(f"{vid}: not downloaded yet (rerun later)")
            continue
        with open(info_path, encoding="utf-8") as f:
            info: dict[str, Any] = json.load(f)
        vtt, source = pick_vtt_human_captions_first(vid, info)
        if not vtt or not source:
            forget_archived_id_without_captions(vid)
            missing.append(
                f"{vid} ({info['title']}): no English captions downloaded; "
                "rerun later, or supply a transcript"
            )
            continue
        folder = os.path.join(VIDEOS, slug(info["title"]))
        os.makedirs(folder, exist_ok=True)
        with open(os.path.join(folder, "transcript.txt"), "w", encoding="utf-8") as f:
            f.write(vtt_to_text(vtt))
        with open(os.path.join(folder, "notes.md"), "w", encoding="utf-8") as f:
            f.write(notes(info, source))
    return missing


def main() -> None:
    ids = sys.argv[1:] or wanted_ids()
    download(ids)
    missing = build(ids)
    py = sys.executable
    subprocess.run([py, "-I", os.path.join(SCRIPTS, "slim-content.py"), VIDEOS], check=True)
    subprocess.run(
        [
            py,
            "-I",
            os.path.join(SCRIPTS, "build-index.py"),
            os.path.join(SKILL, "content"),
            os.path.join(SKILL, "INDEX.md"),
        ],
        check=True,
    )
    sys.stdout.write(f"{len(ids) - len(missing)}/{len(ids)} videos in content/videos/\n")
    for m in missing:
        sys.stdout.write(f"MISSING {m}\n")


if __name__ == "__main__":
    main()
