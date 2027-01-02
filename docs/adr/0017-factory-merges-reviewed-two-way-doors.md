# The factory merges small-blast-radius two-way-door PRs whose review verdict is good-as-is or fixed

Once a human applies `agent:explore`, an `easy-call` cycle runs to the end without them: implement, review, and, when the review verdict is `good-as-is` or `fixed` and explore classed the change a two-way door with a `small` blast radius, the factory merges the PR itself. A `changes-required` verdict, a one-way door no human approved or a `medium` or `large` blast radius goes to the human. Every merge or close triggers a retro (once per ticket, after its last PR: ADR-0026), and the human reads every retro report. Retro files the proposals it rates worth building as tickets, and the human decides which tickets to start and which other proposals to file. This reverses "auto-merge is off; a human merges every PR": the human's review moves from each diff to each retro.

**The merge step's limits** (#540 "The factory merges a reviewed PR that needs no human"). After the review run, the merge step merges only when every limit below holds, and otherwise leaves the PR for a human with a comment giving its reason:

- **Only a ticket's last PR.** It reads the ticket from the PR's single `closes-ticket:<N>` label (ADR-0030) and the door from the latest explore report on that ticket. A PR with no `closes-ticket` label, such as a `part-of-ticket` PR, or with more than one, has no ticket to read, so its door counts as unapproved and a human merges it.
- **Only a small blast radius** (#644 "The factory merges a PR only when its blast radius is small"). It reads the blast radius from the same explore report as the door. A `medium` or `large` one, or a report with none, holds the PR, approved one-way doors included. A data-deleting migration needs no condition of its own: it is a one-way door.
- **Only a trusted explore report.** The report counts when `github-actions[bot]` or the repo's owner, a member or a collaborator wrote it, so nobody else can post a report whose door merges a PR.
- **Only graded tests.** A grading that was skipped, or refused as `too-big` (ADR-0026), holds the PR.
- **Only green, unprotected PRs.** A failing required check, `review / verdict` among them ([ADR-0025](0025-one-way-doors-are-approved-before-they-are-built.md)), holds the PR, and so does a protected path (the brakes or workflows).
- **Only checks that finish in 30 minutes.** The step polls the required checks once a minute for 30 minutes, the CI ceiling of ADR-0026. When they are still running, a human merges.
- **Only the reviewed commit.** It merges with the reviewed head's SHA, so a push after the review leaves the PR.

## Considered options

- **Merge a ticket's middle PRs too, reading the ticket from `part-of-ticket`.** Deferred: the step reads the door through the one ticket a PR closes, and a PR may be part of one ticket and close another, so reading both labels needs a rule for which door counts. Until then a many-PR ticket waits for a human on each PR but the last.
- **Merge any blast radius, trusting the door and the review verdict.** Rejected: Matt Pocock's *Software Factories for Real Engineers* course merges automatically only small-blast-radius two-way doors (#643 "The factory closes its gaps with the software-factory course"); a wrong verdict on a change that reaches far costs more than a human's look.
- **Exempt approved one-way doors from the blast radius.** Rejected: the human approved the design before the build, not how far the diff reaches.
- **Wait for the checks as long as they run.** Rejected: a hung check would hold the merge job, and its runner, forever. A PR whose CI runs past the ceiling needs a human look anyway.
- **Merge when the grading was skipped, since the other checks passed.** Rejected: the grading is what makes an unread PR trustworthy (ADR-0025); without it nothing checked the tests.
- **Keep a human merging every PR.** Rejected: reviewing every diff is the load this removes; the review run's verdict already separates the PRs that need a human.
- **Audit-sample human review, lowering the share as metrics earn it.** Rejected for now: it needs per-cycle metrics, which belong to a separate observability effort measuring the factory from outside. A fixed sample needs none, so one runs (see Consequences).
- **Let retro file every proposal as a ticket.** Rejected: two cycles opened 23 tickets, 17 of them rated not worth building.
- **Let retro file no tickets.** Rejected: a good proposal in a report nobody acts on is lost. The human still brakes by choosing which tickets to start.

## Consequences

- A one-way door no human approved never auto-merges. One they approved before it was built merges like a two-way door ([ADR-0025](0025-one-way-doors-are-approved-before-they-are-built.md)).
- A PR that creates or changes a **deep module**'s **interface** counts as a one-way door, since later code builds on it.
- A wrong `good-as-is` or `fixed` verdict merges unseen; the retro after the merge is where it surfaces, or the **human sample**: a human reads every tenth PR the factory merges in a repo, after the merge (#645 "The factory labels every tenth PR it merges for a human sample").
- Home repo PRs and PRs that touch the brakes or workflows never merge through the step (ADR-0025).
