# A one-way door reaches the human in a PR stack

> **Superseded** on 2026-12-28 by [ADR-0025](0025-one-way-doors-are-approved-before-they-are-built.md): the human approves a one-way door before it is built, so nothing has to be split for them to read.

A one-way door needs human review (ADR-0017), but it usually arrives mixed into a large PR: #378 "Local and cloud runs read each task's Claude settings from one file (#350)" changed 25 files around an 11-line interface. So when a change holds a one-way door and is too big to read in one sitting, the agent opens a **PR stack**: exactly one PR is the one-way door, placed as low as its dependencies allow, and it is the only one the human reads. This holds for cloud runs, local runs and interactive sessions.

- **When:** the change holds a one-way door and touches 6 or more files, not counting generated and empty ones. Otherwise it is one PR. The agent decides before it builds.
- **One-way door:** creating or changing a deep module's interface, breaking a consumer outside the repo, or anything else hard to reverse, such as data or destructive actions. Interface changes that depend on each other count as a single one-way door and share one PR.
- **An interface's PR** holds only the new or changed interface and the scenarios added or edited to back it, marked as expected to fail. When the change breaks existing callers, it also holds the smallest edit that keeps them passing. The PR above implements it. An interface change with no added or edited scenario is not complete.
- **Merging:** the PRs up to the first self-contained point land together in one all-or-nothing merge, so only working code reaches `main`. The human's merge is the approval.
- **Review:** one review run per PR, from the bottom up, each seeing the whole stack. Only the top PR is checked against the ticket's acceptance criteria.

## Considered options

- **Split the ticket instead.** Rejected: a ticket holding only an interface delivers nothing usable.
- **Merge the interface alone, ahead of its implementation.** Rejected: `main` would hold an interface that does nothing.
- **Merge the PRs into each other, then into `main`.** Rejected: the PR the human reads would grow to contain everything.
- **One review run for the whole stack.** Rejected: its fixes to the interface would land away from the PR the human reads.
- **Count only interfaces with consumers outside the repo as one-way doors.** Rejected: a wrong interface is expensive once code builds on it, and a stack makes reviewing it cheap.
- **Plain `git` and `gh` instead of `gh stack`.** Rejected: we would have to write the rebasing and the group merge ourselves.

## Consequences

- An `easy-call` verdict no longer requires a two-way door: a ready ticket with one one-way door goes to implement, and the human's review moves to its PR.
- A ticket with two one-way doors gets `needs-a-human`. When implement finds the second one midway, each gets its own PR and both wait.
- A `changes-required` verdict or a human rejection stops the stack until a human fixes it.
- A stack is one **cycle**, so it gets one retro.
- The factory depends on `gh stack`, which GitHub calls a public preview. The morning rebase is the exception: it uses plain `git`, because on a fresh checkout `gh stack rebase` fails once a lower PR has a new commit.
