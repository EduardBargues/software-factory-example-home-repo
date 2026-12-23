# Human review is audit-sampled, and the factory merges what it does not sample

The **trust ladder** lowers **human review** on two-way-door PRs by **audit sampling**, never by switching it off: per child repo and task, a random share of PRs still goes to a human, and the factory merges the rest. A PR the factory may merge is a two-way door, has a `good-as-is` or `fixed` **review verdict**, green automated checks, and touches nothing outside explore's predicted blast radius; anything else, and every one-way door, still waits for a human. The share steps 100% → 50% → 20% → 10% and never reaches zero, so the **override rate** stays measured. The factory proposes each step down, when the last 20 sampled cycles show an override rate of at most 10% and no **escaped bug**, as a one-line config PR the owner approves by merging. Any escaped bug resets the share to 100%. This reverses "auto-merge is off; a human merges every PR".

## Considered options

- **Remove the gate outright once the numbers are good, and reinstate it on a breach.** Rejected: once no human reviews, nobody can override, so the override rate falls to zero by construction and the brake that would reinstate the gate goes blind.
- **The factory proposes removing the gate, and a human decides.** Rejected for the same reason: the signal dies once the gate is off.
- **Approve a step down with a label.** Rejected: no new labels; merging a PR is already the owner's approval for every change.

## Consequences

- One-way doors are outside the ladder: they always keep human review.
- The sampling share is per repo and task, so a weak repo cannot hide behind a strong one.
