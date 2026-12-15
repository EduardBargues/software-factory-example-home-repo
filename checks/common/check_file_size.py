import argparse
from pathlib import Path

BYTES_PER_TOKEN = 4
HOW_TO_SPLIT = (
    "\nSplit each file along a seam: move a cohesive class or group of "
    "functions into a new module and import it back. Keep each module focused "
    "on one responsibility. Then stage the files and commit again."
)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="check-file-size")
    parser.add_argument("--max-tokens", type=int, default=6000)
    parser.add_argument("paths", nargs="*")
    args = parser.parse_args(argv)
    max_bytes = args.max_tokens * BYTES_PER_TOKEN
    too_big = [
        (name, Path(name).stat().st_size // BYTES_PER_TOKEN)
        for name in args.paths
        if Path(name).is_file() and Path(name).stat().st_size > max_bytes
    ]
    if not too_big:
        return 0
    print("File-size cap: these files are too large to navigate well:")
    for name, tokens in too_big:
        print(f"  - {name}: ~{tokens} tokens (budget {args.max_tokens})")
    print(HOW_TO_SPLIT)
    return 1
