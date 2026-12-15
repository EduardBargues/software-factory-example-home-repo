---
name: delete-comment
description: "Adopt the comment ban on a repo, or sweep every comment out of one file."
disable-model-invocation: true
---

Code comments are banned, docstrings included (home repo ADR-0011). The **Shared check** `check-comments` enforces the ban against a **Lint baseline**, `.comment-baseline.json`: per-file counts that may only go down. This skill brings a repo under the check, then ratchets its baseline to zero, one file at a time.

Pick the mode from the user's argument:

- `adopt`: the repo has no `check-comments` hook yet. Follow [`ADOPT.md`](ADOPT.md). Interactive only.
- `sweep [path]`: delete every comment in one file. Follow [`SWEEP.md`](SWEEP.md). Runs interactively or AFK from the **Lint rule ratchet** task.

With no argument, take `sweep` if `.comment-baseline.json` exists, else `adopt`.
