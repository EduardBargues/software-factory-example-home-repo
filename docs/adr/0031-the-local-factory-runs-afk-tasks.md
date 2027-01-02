# The local factory runs AFK tasks

The **local factory** runs explore, implement and review as **AFK** steps, where Matt Pocock's *Software Factories for Real Engineers* course keeps local runs for **HITL** work. Three reasons:

- **Billing.** Each developer's local runs are billed to their own Claude credential, a subscription token by default, while every cloud run of a repo goes through its one owner's subscription token or API billing (ADR-0014).
- **Teammates.** A developer can run the local factory on a repo without its cloud factory's workflows and required checks, so a teammate who doesn't want the factory isn't made to use it.
- **Overnight batches.** The owner queues dozens of home-repo tickets overnight, then corrects the decisions in the morning and consolidates them in ADRs. The home repo has no ticket pipeline, so these run the task skills in local agent sessions. This way of working is for the home repo, not grill-bot.

## Considered options

- **Keep local runs for HITL work, as the course does, and run every AFK step on the cloud runner.** Rejected for the three reasons above.

## Consequences

- The local factory never merges, whatever the door: its implement run opens a draft PR, the local review run follows on its own, and a human decides whether to merge. Relabelling the PR for a cloud review hands the merge to the cloud factory (ADR-0025).
- ADR-0006's `sf:local` owner label now routes implement and review as well as explore, and a child repo's cloud tasks skip a ticket or PR that carries it.
