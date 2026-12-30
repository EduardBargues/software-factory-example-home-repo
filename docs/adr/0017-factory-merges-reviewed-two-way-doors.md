# The factory merges two-way-door PRs whose review verdict is good-as-is or fixed

Once a human applies `agent:explore`, an `easy-call` cycle runs to the end without them: implement, review, and, when the review verdict is `good-as-is` or `fixed` and explore classed the change a two-way door, the factory merges the PR itself. A `changes-required` verdict or a one-way door goes to the human. Every merge or close triggers a retro (once per ticket, after its last PR: ADR-0026), and the human reads every retro report. Retro files the proposals it rates worth building as tickets, and the human decides which tickets to start and which other proposals to file. This reverses "auto-merge is off; a human merges every PR": the human's review moves from each diff to each retro.

## Considered options

- **Keep a human merging every PR.** Rejected: reviewing every diff is the load this removes; the review run's verdict already separates the PRs that need a human.
- **Audit-sample human review, lowering the share as metrics earn it.** Rejected for now: it needs per-cycle metrics, which belong to a separate observability effort measuring the factory from outside.
- **Let retro file every proposal as a ticket.** Rejected: two cycles opened 23 tickets, 17 of them rated not worth building.
- **Let retro file no tickets.** Rejected: a good proposal in a report nobody acts on is lost. The human still brakes by choosing which tickets to start.

## Consequences

- A one-way door no human approved never auto-merges. One they approved before it was built merges like a two-way door ([ADR-0025](0025-one-way-doors-are-approved-before-they-are-built.md)).
- A PR that creates or changes a **deep module**'s **interface** counts as a one-way door, since later code builds on it.
- A wrong `good-as-is` or `fixed` verdict merges unseen; the retro after the merge is where it surfaces.
