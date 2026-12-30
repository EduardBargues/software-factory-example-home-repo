# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = ["fastembed==0.10.0"]
# ///
import argparse
import glob
import hashlib
import importlib
import json
import math
import os
import re
import sys
import tempfile
import zipfile
from collections import Counter
from collections.abc import Iterable
from itertools import pairwise
from typing import Protocol, TypedDict

import numpy as np
import numpy.typing as npt

SKILL = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT = os.path.join(SKILL, "content")
INDEX = os.path.join(SKILL, ".index")
INDEX_FILE = os.path.join(INDEX, "index.npz")
MODEL = "BAAI/bge-small-en-v1.5"
CHUNKER_VERSION = "6"
CRUMB_SEP = " \N{SINGLE RIGHT-POINTING ANGLE QUOTATION MARK} "
ELLIPSIS = "\N{HORIZONTAL ELLIPSIS}"
TXT_WORDS_UNDER_MODEL_512_TOKEN_LIMIT = 350
TXT_OVERLAP_WORDS = 50
MD_MAX_LINES = 25
RRF_K_LOW_SO_A_TOP_HIT_IN_EITHER_RANKING_WINS = 5
FUSE_TOP_N_PER_RANKING = 100
PICK_TOP_N = 200
TITLE_SEARCH_LINES = 5
STOP_WORDS = set(
    [
        "a",
        "an",
        "and",
        "are",
        "as",
        "at",
        "be",
        "but",
        "by",
        "can",
        "do",
        "does",
        "for",
        "from",
        "how",
        "i",
        "if",
        "in",
        "is",
        "it",
        "its",
        "me",
        "my",
        "of",
        "on",
        "or",
        "so",
        "that",
        "the",
        "this",
        "to",
        "was",
        "we",
        "what",
        "when",
        "where",
        "which",
        "who",
        "why",
        "will",
        "with",
        "you",
        "your",
    ]
)


Floats = npt.NDArray[np.float32]


class Chunk(TypedDict):
    path: str
    start: int
    end: int
    label: str
    text: str


class Embedder(Protocol):
    def passage_embed(self, texts: list[str]) -> Iterable[Floats]: ...

    def query_embed(self, query: str) -> Iterable[Floats]: ...


def tokens(s: str) -> list[str]:
    return [t for t in re.findall(r"[a-z0-9]+", s.lower()) if t not in STOP_WORDS]


def title_of(lines: list[str], fallback: str) -> str:
    for line in lines[:TITLE_SEARCH_LINES]:
        if line.startswith("# "):
            return line[2:].strip()
    return fallback


def is_video(path: str) -> bool:
    return path.split(os.sep, maxsplit=1)[0] == "videos"


def overlap_start_stepping_back_whole_lines(words: list[int], s: int, e: int) -> int:
    nxt = e - 1 if e - 1 > s else e
    back = words[nxt] if nxt < e else 0
    while nxt - 1 > s and back + words[nxt - 1] <= TXT_OVERLAP_WORDS:
        nxt -= 1
        back += words[nxt]
    return nxt


def word_windows(lines: list[str]) -> list[tuple[int, int]]:
    words = [len(line.split()) for line in lines]
    windows: list[tuple[int, int]] = []
    s = 0
    while s < len(lines):
        e, n = s, 0
        while e < len(lines) and (e == s or n + words[e] <= TXT_WORDS_UNDER_MODEL_512_TOKEN_LIMIT):
            n += words[e]
            e += 1
        windows.append((s, e))
        if e >= len(lines):
            break
        s = overlap_start_stepping_back_whole_lines(words, s, e)
    return windows


def section_starts_folding_title_only_intro(lines: list[str]) -> list[int]:
    starts, fence = [0], False
    for i, line in enumerate(lines):
        if line.startswith("```"):
            fence = not fence
        elif not fence and line.startswith("## ") and i > 0:
            starts.append(i)
    if len(starts) > 1 and all(
        not line.strip() or line.startswith("# ") for line in lines[: starts[1]]
    ):
        del starts[1]
    starts.append(len(lines))
    return starts


def md_ranges(rel: str, lines: list[str], crumb: str, stem: str) -> list[tuple[int, int, str]]:
    title = title_of(lines, stem)
    out = []
    for a, b in pairwise(section_starts_folding_title_only_intro(lines)):
        section = next((line[3:].strip() for line in lines[a:b] if line.startswith("## ")), "intro")
        if is_video(rel) and section == "Description":
            continue
        for s in range(a, b, MD_MAX_LINES):
            e = min(b, s + MD_MAX_LINES)
            out.append((s, e, f"{crumb}{CRUMB_SEP}{title}{CRUMB_SEP}{section}"))
    return out


def note_of_transcript(rel: str) -> str:
    if is_video(rel):
        return os.path.join(os.path.dirname(rel), "notes.md")
    return os.path.splitext(rel)[0] + ".md"


def txt_ranges(rel: str, lines: list[str], crumb: str, stem: str) -> list[tuple[int, int, str]]:
    md = os.path.join(CONTENT, note_of_transcript(rel))
    title = stem
    if os.path.exists(md):
        with open(md, encoding="utf-8") as f:
            title = title_of(f.read().split("\n"), stem)
    return [
        (s, e, f"{crumb}{CRUMB_SEP}{title}{CRUMB_SEP}transcript") for s, e in word_windows(lines)
    ]


def chunk_file(rel: str, text: str) -> list[Chunk]:
    lines = text.split("\n")
    parts = rel.split(os.sep)
    crumb_without_top_folder = CRUMB_SEP.join(p for p in parts[1:-1])
    stem = os.path.splitext(parts[-1])[0]
    ranges = md_ranges if rel.endswith(".md") else txt_ranges
    chunks: list[Chunk] = []
    for s, e, label in ranges(rel, lines, crumb_without_top_folder, stem):
        body = "\n".join(lines[s:e]).strip()
        if body:
            chunks.append({"path": rel, "start": s + 1, "end": e, "label": label, "text": body})
    return chunks


def content_files() -> list[str]:
    files = glob.glob(os.path.join(CONTENT, "**", "*.md"), recursive=True)
    files += glob.glob(os.path.join(CONTENT, "**", "*.txt"), recursive=True)
    return sorted(files)


def fingerprint(files: list[str]) -> str:
    h = hashlib.sha256(f"{MODEL}|{CHUNKER_VERSION}".encode())
    for p in files:
        h.update(os.path.relpath(p, CONTENT).encode())
        with open(p, "rb") as f:
            h.update(hashlib.sha256(f.read()).digest())
    return h.hexdigest()


def model_imported_lazily_for_fast_startup() -> Embedder:
    fastembed = importlib.import_module("fastembed")
    cache = os.path.join(os.path.expanduser("~"), ".cache", "fastembed")
    embedder: Embedder = fastembed.TextEmbedding(MODEL, cache_dir=cache)
    return embedder


def read_index_if_current(fp: str) -> tuple[list[Chunk], Floats] | None:
    try:
        with np.load(INDEX_FILE) as saved:
            if str(saved["fingerprint"]) == fp:
                chunks: list[Chunk] = json.loads(str(saved["chunks"]))
                return chunks, saved["vectors"]
    except (OSError, EOFError, ValueError, KeyError, zipfile.BadZipFile):
        pass
    return None


def write_index_atomically(fp: str, chunks: list[Chunk], vecs: Floats) -> None:
    os.makedirs(INDEX, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=INDEX, suffix=".tmp")
    try:
        with os.fdopen(fd, "wb") as f:
            np.savez(f, fingerprint=np.array(fp), chunks=np.array(json.dumps(chunks)), vectors=vecs)
        os.replace(tmp, INDEX_FILE)
    except BaseException:
        os.unlink(tmp)
        raise


def load_or_build(force: bool) -> tuple[list[Chunk], Floats, Embedder | None]:
    files = content_files()
    fp = fingerprint(files)
    saved = None if force else read_index_if_current(fp)
    if saved:
        return *saved, None
    sys.stderr.write(f"Building index over {len(files)} files{ELLIPSIS}\n")
    chunks: list[Chunk] = []
    for p in files:
        with open(p, encoding="utf-8") as f:
            chunks += chunk_file(os.path.relpath(p, CONTENT), f.read())
    m = model_imported_lazily_for_fast_startup()
    vecs = np.array(
        list(m.passage_embed([f"{c['label']}\n{c['text']}" for c in chunks])), dtype=np.float32
    )
    vecs /= np.linalg.norm(vecs, axis=1, keepdims=True)
    write_index_atomically(fp, chunks, vecs)
    sys.stderr.write(f"Indexed {len(chunks)} chunks.\n")
    return chunks, vecs, m


def bm25(query_toks: list[str], docs: list[list[str]], k1: float = 1.5, b: float = 0.75) -> Floats:
    n = len(docs)
    avg = sum(len(d) for d in docs) / max(n, 1)
    df = Counter(t for d in docs for t in set(d))
    scores = np.zeros(n, dtype=np.float32)
    for i, d in enumerate(docs):
        tf = Counter(d)
        for t in set(query_toks):
            if t in tf:
                idf = math.log(1 + (n - df[t] + 0.5) / (df[t] + 0.5))
                scores[i] += idf * tf[t] * (k1 + 1) / (tf[t] + k1 * (1 - b + b * len(d) / avg))
    return scores


def snippet(text: str, q_toks: list[str], n: int = 3, width: int = 200) -> list[str]:
    lines = [line for line in text.split("\n") if line.strip()]
    ranked = sorted(range(len(lines)), key=lambda i: -len(set(tokens(lines[i])) & set(q_toks)))
    pick = sorted(ranked[:n])
    return [lines[i][:width] for i in pick]


def lesson_key(path: str) -> str:
    if is_video(path):
        return os.path.dirname(path)
    stem = os.path.splitext(os.path.basename(path))[0]
    return os.path.join(
        os.path.dirname(path), re.sub(r"-(problem|solution)$", "", re.sub(r"^\d+-", "", stem))
    )


def pick_one_chunk_per_lesson_then_backfill(chunks: list[Chunk], rrf: Floats, k: int) -> list[int]:
    ranked = [int(i) for i in np.argsort(-rrf) if rrf[i] > 0][:PICK_TOP_N]
    best_chunk_of_lesson: dict[str, int] = {}
    for i in ranked:
        best_chunk_of_lesson.setdefault(lesson_key(chunks[i]["path"]), i)
    chosen = list(best_chunk_of_lesson.values())[:k]
    taken = set(chosen)
    chosen += [i for i in ranked if i not in taken][: k - len(chosen)]
    return chosen


def best_transcript_passage_of_note(chunks: list[Chunk], rrf: Floats, i: int) -> int | None:
    if not chunks[i]["path"].endswith(".md"):
        return None
    key = lesson_key(chunks[i]["path"])
    txt = [
        j
        for j, c in enumerate(chunks)
        if c["path"].endswith(".txt") and lesson_key(c["path"]) == key
    ]
    best = max(txt, key=lambda j: rrf[j], default=None)
    return best if best is not None and rrf[best] > 0 else None


def fuse_top_ranks_keyword_rank_needs_a_query_word(
    sem: Floats, kw: Floats, allowed: npt.NDArray[np.bool_]
) -> Floats:
    rrf = np.zeros(len(sem), dtype=np.float32)
    for scores, eligible in ((sem, allowed), (kw, allowed & (kw > 0))):
        order = [i for i in np.argsort(-scores) if eligible[i]][:FUSE_TOP_N_PER_RANKING]
        for rank, i in enumerate(order):
            rrf[i] += 1 / (RRF_K_LOW_SO_A_TOP_HIT_IN_EITHER_RANKING_WINS + rank)
    return rrf


def write_results(chunks: list[Chunk], rrf: Floats, k: int, q_toks: list[str]) -> None:
    out = sys.stdout
    for i in pick_one_chunk_per_lesson_then_backfill(chunks, rrf, k):
        c = chunks[i]
        out.write(f"content/{c['path']}:{c['start']}-{c['end']}  ({c['label']})\n")
        for line in snippet(c["text"], q_toks):
            out.write(f"    {line}\n")
        j = best_transcript_passage_of_note(chunks, rrf, i)
        if j is not None:
            t = chunks[j]
            out.write(f"  + passage: content/{t['path']}:{t['start']}-{t['end']}\n")
            for line in snippet(t["text"], q_toks, n=2):
                out.write(f"      {line}\n")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("query", nargs="?")
    ap.add_argument("-k", type=int, default=10)
    ap.add_argument(
        "--source", help="only paths containing this substring, e.g. ai-coding-crash-course"
    )
    ap.add_argument("--rebuild", action="store_true")
    a = ap.parse_args()
    chunks, vecs, m = load_or_build(a.rebuild)
    if not a.query:
        return
    q_toks = tokens(a.query)
    m = m or model_imported_lazily_for_fast_startup()
    q_vec = np.array(next(iter(m.query_embed(a.query))), dtype=np.float32)
    sem = vecs @ (q_vec / np.linalg.norm(q_vec))
    kw = bm25(q_toks, [tokens(c["label"] + " " + c["text"]) for c in chunks])
    source_without_printed_prefix = (a.source or "").removeprefix("content/")
    allowed = np.array([source_without_printed_prefix in c["path"] for c in chunks])
    if not allowed.any():
        sys.exit(f"No content path contains '{source_without_printed_prefix}'.")
    rrf = fuse_top_ranks_keyword_rank_needs_a_query_word(sem, kw, allowed)
    write_results(chunks, rrf, a.k, q_toks)


if __name__ == "__main__":
    main()
