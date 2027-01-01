# One-way doors are approved before they are built

The human decides what is hard to undo, and a process they trust judges everything else. When a change holds a **one-way door**, the agent shows it to them before building: for an interface, its types, a table of what each field is for and a "when / feedback" table. They answer yes, no or with feedback. They don't review PRs, code or tests. Given/when/then tests and PR stacks (ADR-0022) were ways of staying in control by reading, and they put the attention in the wrong place: reading a test says little about whether it catches a bug, and reading a finished design comes too late to change it cheaply.

- **What needs approval:** creating or changing a deep module's interface, breaking a consumer outside the repo, or anything else hard to reverse, such as data or destructive actions. A change with none of these asks nothing.
- **How it is asked:** by hand, in the session, with the `show-me` skill: first why the change is worth making, then its data flow, files and calls (the skill says how), then the decision. Types alone don't say where an interface lives or who calls it, and a map of the whole system has too many pieces to read (2026-12-28). In the cloud, explore gives `needs-a-human` and grill-bot asks in Slack. The approved design is recorded in the ticket, and implement builds that.
- **When the build departs from it:** a one-way door found midway, or one that has to change, needs a new yes. A factory run can't ask, so it marks the door "not approved" and the PR waits.
- **One ticket, one PR**, whatever its door. Narrowed by ADR-0026: a ticket ships as several PRs, one at a time, when one PR would be over the grading budget or holds a part the human must review, a change to the brakes or workflows. A one-way door is not such a part: its design is approved before it is built.
- **What makes the rest trustworthy:** the brakes, a separate review run, and mutation testing (ADR-0021), whose unanswered new gaps block a PR. The factory merges a PR when all of them pass.
- **What the human still reviews:** changes to the brakes and workflows themselves, since they are what is being trusted, and every retro report (ADR-0017).

Until the factory merges on its own (#274 "Spec: the factory runs a ticket from explore to merge on its own"), a human still merges.

> **Update (2026-12-31):** a session may merge a PR for the human only when they hand it the merge explicitly, and never a PR that touches the brakes, a workflow or a one-way door: those stay the human's to merge. An interactive session checks its ticket for a one-way door before it builds and asks in the session, with `show-me`. Marking a door "not approved" is for factory runs, which can't ask. Both came from #383 "Spec: the factory's tests catch real bugs", where a session told to merge on green merged a brake change (#548 "The engine follows the same coverage rule as Python (#461)"), and built a one-way door before asking (#561 "A daily run closes the test gaps in one file (#424)").

> **Update (2027-01-01):** the factory now merges on its own after a review run (#540 "The factory merges a reviewed PR that needs no human"), so "Until the factory merges on its own, a human still merges" no longer holds. It reads a one-way door as approved when the latest explore report on the PR's ticket gave `easy-call` and the PR body's `**Door:**` line doesn't say "not approved". Home repo PRs, and PRs that touch the brakes or workflows, still wait for a human.

> **Update (2027-01-02):** a PR merges only when its review passes with no changes required (#631 "A PR merges only when its review passes with no changes required"). A review run ends by posting the check `review / verdict` as GitHub Actions; one started by review's own push posts none, since that commit already has it. It passes on the commit review left when the **review verdict** is `good-as-is` or `fixed`. It fails when it is `changes-required`, or when the review failed, timed out, hit a usage limit or was cancelled. A run cancelled before it gets that far may post no check, which holds the PR too. A failed review is re-run, by a push or by adding `agent:review` again (removing it first if the PR has it), never skipped. `review / verdict` is a required check on main in the hub and in grill-bot, bound to GitHub Actions, and the factory's merge step waits for it. Nobody, person or agent, marks a changes-required PR ready to merge by hand.
>
> - **When it runs.** In the hub, review runs when a PR opens and on every push. In a child, it runs when `agent:review` is added and on every push to a PR that carries the label. It skips a push review made itself. So a rebase is reviewed again.
> - **What it judges.** A review run judges each directive a PR adds to mark a mutant not worth a test (noise, or a real gap?) and doesn't grade the tests: CI grades. A `part-of-ticket` PR is judged only on the criteria its plan items deliver.
> - **Exceptions.** A fork PR gets no cloud review, nor does an `sf:local` PR in a child, so neither can merge until one runs: for `sf:local`, remove it and `agent:review`, then add `agent:review` again.
> - **Accepted risk.** A writer who adds a workflow posting a check of that name passes it. Workflow changes stay the human's to review, so this is accepted.

> **Update (2027-01-02):** the factory also merges only a `small` blast radius, approved one-way doors included (ADR-0017, #644 "The factory merges a PR only when its blast radius is small").

## Considered options

- **Keep PR stacks, without tests in the PR the human reads.** Rejected: the human still reviews after the build, and splitting, reviewing and rebasing stacks costs more than it returns.
- **Approve nothing, and rely on the process alone.** Rejected: no check can tell whether an interface is the right one, and a wrong one is expensive once code builds on it.
- **Approve the ticket instead of the design.** Rejected: the interface is often settled only after the ticket is written.

## Consequences

- The human answers earlier and reads less, but a cloud ticket with a one-way door waits for them before it is built.
- A wrong implementation of an approved design can merge unseen. The retro after the merge is where it surfaces.
