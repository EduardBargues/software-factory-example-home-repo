import argparse
from pathlib import Path

from checks.python.test_gaps.next_file import next_file


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="test-gaps-file",
        description="Print the file graded longest ago and record it as graded now.",
    )
    parser.add_argument("graded", type=Path, help="JSON file of the last time each file was graded")
    picked = next_file(Path.cwd(), parser.parse_args(argv).graded)
    if picked:
        print(picked)
    return 0
