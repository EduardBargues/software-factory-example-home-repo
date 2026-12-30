import os
import shutil
import subprocess
import sys
from pathlib import Path

SKILL = Path(__file__).resolve().parents[2] / ".claude" / "skills" / "ask-matt-public-videos"

YT_DLP = """
import json
import sys
from pathlib import Path

args = sys.argv[1:]
raw = Path(args[args.index("-o") + 1]).parent
archive = Path(args[args.index("--download-archive") + 1])
for url in Path(args[args.index("-a") + 1]).read_text().split():
    vid = url.split("v=")[1]
    info = {"id": vid, "title": f"Talk {vid}", "upload_date": "20260102"}
    (raw / f"{vid}.info.json").write_text(json.dumps(info))
    if vid == "captioned":
        (raw / f"{vid}.en-orig.vtt").write_text(
            "WEBVTT\\n\\n00:00.000 --> 00:01.000\\nHello there.\\n\\n"
            "00:01.000 --> 00:02.000\\nHello there.\\n<c>Bye.</c>\\n"
        )
    with archive.open("a") as done:
        done.write(f"youtube {vid}\\n")
"""


def test_when_one_video_has_captions_and_another_has_none(tmp_path: Path) -> None:
    skill = tmp_path / "skill"
    shutil.copytree(SKILL / "scripts", skill / "scripts")
    fake = tmp_path / "bin" / "yt-dlp"
    fake.parent.mkdir()
    fake.write_text(f"#!{sys.executable}\n{YT_DLP}", encoding="utf-8")
    fake.chmod(0o755)

    done = subprocess.run(
        [sys.executable, "-I", str(skill / "scripts" / "fetch.py"), "captioned", "silent"],
        env={**os.environ, "PATH": f"{fake.parent}{os.pathsep}{os.environ['PATH']}"},
        capture_output=True,
        text=True,
        check=True,
    )

    video = skill / "content" / "videos" / "talk-captioned"
    assert (video / "transcript.txt").read_text() == "Hello there.\nBye.\n"
    assert "- Uploaded: 2026-01-02" in (video / "notes.md").read_text()
    assert "videos/talk-captioned/notes.md" in (skill / "INDEX.md").read_text()
    assert "1/2 videos in content/videos/" in done.stdout
    assert "MISSING silent (Talk silent): no English captions" in done.stdout
    assert (skill / ".raw" / "done.txt").read_text() == "youtube captioned\n"
