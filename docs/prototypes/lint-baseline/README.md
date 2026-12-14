# Prototype: the Lint baseline

Resolves [#49](https://github.com/EduardBargues/software-factory-example-home-repo/issues/49). This is a throwaway prototype of the **Lint baseline** behaviour for the comment ban (map #44), not the Shared check. Comment detection here is a stand-in (Python `tokenize`/`ast`, `#` and `//` line prefixes); the real check uses the hybrid from #45.

Run it: `bash demo.sh` (it builds a throwaway git repo in a temp dir).

## Behaviour (accepted)

1. **Format:** JSON, `{"files": {"<repo-relative path>": <count>}}`, only files with count > 0, sorted. No total.
2. **Exact:** the baseline always equals the actual counts. A count above its entry is a new comment; one below is a stale entry.
3. **Lowering:** locally the hook rewrites the baseline to the actual counts and fails once (re-stage and commit), like grill-bot's coverage ratchet. CI never writes; it fails and says to commit locally.
4. **Deletes and renames** are handled by that same flow. A rename (git's rename detection on the change) carries the old entry to the new path; a rename with heavy edits (below git's similarity threshold) is a delete plus a new file, so its comments fail as new.
5. **Only down:** the baseline is compared with the base commit's baseline; any raised or new entry fails, except an entry carried over by a detected rename.
6. **Pinpointing:** the failure lists every comment in an over-limit file and marks the new ones `NEW` from the diff.
7. **Adoption:** no baseline fails with a pointer to `/delete-comment adopt`, which runs the check with `--init`.
8. **CI base ref:** the check derives the merge base with the default branch itself, falling back to `HEAD`. (The prototype reads `COMMENT_BASELINE_BASE`.)
9. **Failure message** teaches the fix: categories, the Rationale order (ADR → code/test → commit/PR → delete), no `WHY:` exception, the exempt directives, and "never edit the baseline to make room".

## Transcript

## 0. Adopt: generate the baseline from the current comments

```text
comment-check: no .comment-baseline.json. Adopt the ban with `/delete-comment adopt`, which runs this check with --init.
[exit 1]
comment-check: wrote .comment-baseline.json with 4 comments in 2 files.
[exit 0]
--- .comment-baseline.json
{
  "files": {
    "scripts/run.sh": 1,
    "src/app.py": 3
  }
}
[exit 0]
```

## 1. A new comment in a file with no comments

```text
comment-check: new code comments.
  src/clean.py: 1 comments, baseline allows 0
    NEW src/clean.py:2  # WHY: zero is the neutral value

How to fix: code comments are banned (ADR "Code comments are banned"), including docstrings.
There is NO exception for WHY: comments. Decide what each comment is (first match wins):
  Excuse     -> delete it, and file one `tech-debt` issue per underlying hack
  Rationale  -> move it to the first that fits:
                  1. an ADR (hard to reverse, surprising without context, a real trade-off)
                  2. the code or a test (a better name, a type, a test that pins the behaviour)
                  3. the commit message or PR body
                  4. nowhere: delete it
  Stale      -> delete it
  Tautology  -> delete it
Tool directives are exempt (noqa, type: ignore, nosec, pragma: no cover, shellcheck, gitleaks:allow, SPDX).
Never edit .comment-baseline.json to make room: counts may only go down.
[exit 1]
```

## 2. A new comment in a file that already has comments

```text
comment-check: new code comments.
  src/app.py: 4 comments, baseline allows 3
        src/app.py:1  """App module."""
        src/app.py:6  # sum the list
    NEW src/app.py:7  # fast path
        src/app.py:12  # HACK: retry because the API flakes

(How to fix: the same block as in scenario 1)
[exit 1]
```

## 3. A comment is deleted: the hook lowers the baseline and fails once

```text
comment-check: lowered .comment-baseline.json. Stage it and commit again:
  src/app.py: 3 -> 2
[exit 1]
[exit 0]
```

## 4. The same deletion in CI, with the baseline left high

```text
comment-check: the baseline is not tight. Commit locally so the hook lowers it:
  scripts/run.sh: 1 -> 0
[exit 1]
comment-check: lowered .comment-baseline.json. Stage it and commit again:
  scripts/run.sh: 1 -> 0
[exit 1]
```

## 5. A file is renamed

```text
comment-check: lowered .comment-baseline.json. Stage it and commit again:
  moved src/app.py -> src/core.py (2)
[exit 1]
[exit 0]
```

## 6. A file with comments is deleted

```text
comment-check: lowered .comment-baseline.json. Stage it and commit again:
  src/core.py: 2 -> 0
[exit 1]
[exit 0]
```

## 7. An agent raises the baseline by hand to make room

```text
comment-check: the baseline was raised. Counts may only go down.
  src/clean.py: baseline 1, but HEAD allows 0

(How to fix: the same block as in scenario 1)
[exit 1]
```
