# A ticket ships in PRs that fit the grading budget

A PR's **grading** should take at most 10 minutes, so every PR stays small, and a ticket that can't fit in one ships as several. Size is counted in **changed lines**. The budget is 120 engine lines or 40 Python lines, measured on 27 graded runs on 2026-12-30, and a PR with both counts `engine/120 + Python/40`. CI checks the size before it grades, and refuses a PR over 1.8 times the budget: 216 engine or 72 Python lines (`checks/python/grading_budget/`). The refused PR is not graded: its grading reads `too-big`, with the counts and "split this PR", and its test-gaps check fails. On the same measurements that limit is about 15 minutes, the longest the owner accepts for one CI run. Each language's grading also has a fixed setup time, so the time grows more slowly than the size. A PR with both pays both setups, so a mixed PR at the limit can run a little longer; that is accepted, since one PR usually lands in one module and so one language.

This narrows ADR-0025's "One ticket, one PR". That rule came from dropping PR stacks for one-way doors, and never weighed size. It came up when PR #530 "Engine code lives in the use case that needs it (#314)" timed out at 60 minutes (#550 "Spec: a PR is graded within 10 minutes").

- **One at a time.** A ticket's PRs land in order, each started from main after the previous one merges. They are never stacked, so nothing is rebased onto a squashed branch.
- **Each PR leaves main working**, with every brake green and nothing that already works broken. A **skeleton** is allowed: an interface merged before its implementation, which answers every call with "not built yet". A new interface is still a one-way door and is approved first (ADR-0025).
- **Explore estimates, implement plans.** Explore estimates the PRs from the changed lines against the budget, cut at **deep module** boundaries (such as a use case, a shared adapter or a check), with a part a human must review in a PR of its own. The estimate is where implement starts; implement's plan sets the real count.
- **A ticket is never split for size.** Tickets define unique, self-contained behaviours, whatever their size, and a ticket may need any number of PRs as long as each fits the budget. Only a ticket's PRs split, and for two reasons: one PR would make CI take too long (over the budget), or it holds a part a human must review: a change to the brakes or workflows (ADR-0025). A one-way door is not such a part, since its design is approved before it is built.
- **The plan is the ticket's record of its PRs.** Implement's first run writes the plan as one comment on the ticket, one item per PR in landing order with the three views of a plan (data flow, files, calls), and each later run builds the next unticked item from latest main. It lives in a comment, not the ticket body or a PR body, because several PRs share it; each PR links to it and names the items it delivers. When an item's PR merges, the item is ticked there with the PR's number, `(#pr)`. A PR carries the label `part-of-ticket:<N>` while items are left after its own, and only the last item's PR carries `closes-ticket:<N>`, which closes the ticket when it merges.
- **A PR closed before the last is a stop.** When a PR that isn't the last closes unmerged, its ticket waits for a human, who rebuilds or re-plans the item and hands the ticket back to implement. A closed last PR ends the ticket, as a single PR does.
- **Once per PR, once per ticket.** Review runs on every PR, with the ticket as its spec. The retro and the **ticket record** run once, when the last PR merges or closes.

## Considered options

- **Check a sample of the agent's own mutation run in CI.** Rejected: it brings back the trust problem ADR-0021 rejected, and the owner wanted no loss of review quality.
- **Grade only the first push and the last.** Rejected: CI can't tell which push holds the fixes, and the pushes in between would go ungraded.
- **Stryker's incremental mode.** Rejected: it can reuse a stale result when a file it doesn't compare changes, and it is hard to follow from outside.
- **One limit for every language.** Rejected: Python makes about four times as many mutants per line as the engine, so one number either strangles engine PRs or lets Python PRs run long.
- **An exception label for large tickets.** Rejected: it makes the limit optional. A large ticket ships as several PRs instead.
- **Reorganising the tests first.** Deferred: test runtime, not process startup, dominates an engine mutant, and small PRs already reach the budget. If gradings still run long, split the slowest test files first. Static mutants are never skipped.

## Consequences

- A large ticket takes longer from start to merge, because its PRs wait on each other, but each push is graded in minutes.
