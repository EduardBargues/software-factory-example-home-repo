# The local factory runs AFK tasks

The **local factory** runs the same **AFK** tasks as the cloud (explore, implement, review), not only **HITL** work as Matt Pocock's *Software Factories for Real Engineers* course keeps local runs for. Three reasons: local runs use the owner's subscription billing; a teammate who doesn't want the factory isn't made to use it, since only a developer who starts the local factory runs it; and the owner queues dozens of home-repo tickets overnight, then corrects the decisions in the morning and consolidates them in ADRs. That overnight way of working is for the home repo, not grill-bot.

## Considered options

- **Keep local runs for HITL work, as the course does; every AFK task runs on the cloud runner.** Rejected: the cloud factory runs on every ticket of a repo that has it, which imposes it on the whole team, and an overnight batch of dozens of tickets would spend the cloud's usage limits and minutes that a developer's own machine and subscription already cover.

## Consequences

- The local factory never merges, whatever the door: an AFK local run ends at a PR ready for human review, and the morning correction is that human review.
- A ticket chooses its runner by the `sf:local` owner label (ADR-0006), so local and cloud AFK runs never handle the same ticket.
