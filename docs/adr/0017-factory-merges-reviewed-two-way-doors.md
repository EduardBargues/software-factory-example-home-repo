# The factory merges two-way-door PRs whose review verdict is good-as-is or fixed

Once a human applies `agent:explore`, an `easy-call` cycle runs to the end without them: implement, review, and, when the review verdict is `good-as-is` or `fixed` and explore classed the change a two-way door, the factory merges the PR itself. A `changes-required` verdict or a one-way door goes to the human. Every merge or close triggers a retro, and the human reads every retro report and decides which proposals become tickets. This reverses "auto-merge is off; a human merges every PR": the human's review moves from each diff to each retro.

## Considered options

- **Keep a human merging every PR.** Rejected: reviewing every diff is the load this removes; the review run's verdict already separates the PRs that need a human.
- **Audit-sample human review, lowering the share as metrics earn it.** Rejected for now: it needs per-cycle metrics, which belong to a separate observability effort measuring the factory from outside.
- **Let retro file its proposals as tickets on its own.** Rejected: the human reading every retro is the remaining brake, and choosing what to file is how it brakes.

## Consequences

- One-way doors never auto-merge.
- A PR that creates a **deep module**'s **interface** counts as a one-way door, since later code builds on it.
- A wrong `good-as-is` or `fixed` verdict merges unseen; the retro after the merge is where it surfaces.
