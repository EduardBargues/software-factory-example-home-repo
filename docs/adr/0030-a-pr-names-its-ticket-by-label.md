# A PR names its ticket through a label, never a closing keyword

A PR links to its ticket through a **ticket label**: `part-of-ticket:<N>` while the ticket has PRs left after this one, `closes-ticket:<N>` on its last PR. The `links / check` refuses a PR with no ticket label, a malformed one or a look-alike (`Closes-ticket:7`, `closes-ticket:07`), or one naming a PR or a missing issue. When a PR merges, the `links / close` job closes every open ticket its `closes-ticket` labels name. The PR body names the ticket only as plain text, `Part of #N` or `Finishes #N`, and never with GitHub's closing keywords (`Closes`, `Fixes`, `Resolves`).

## Considered options

- **GitHub's `Closes #N` in the PR body.** Rejected: a ticket that ships in several PRs (ADR-0026) would close when its first PR merges, and body text is free prose that no check can hold to a shape.
- **Read the ticket from the branch name or the body.** Rejected: both are free text a person or an agent can get wrong silently; a label is structured, visible on the PR and checkable.
- **Close tickets from the implement run.** Rejected: hand-made and local PRs would never close theirs. The close job runs on every merged PR, whoever opened it.

## Consequences

- The factory's once-per-ticket steps read the label: the merge step merges only a `closes-ticket` PR (ADR-0017), and the retro and the ticket record run when it merges or closes (ADR-0026).
- A PR that by design has no ticket (the comment-ratchet sweeps, the daily test-gaps PRs, a **fix now**) fails `links / check`; until those name a ticket or are exempted, the check can't be a required status.
- A pasted `Closes #N` still closes the ticket through GitHub. The skills and implement's PR body never write one.
