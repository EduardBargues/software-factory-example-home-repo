# Merging to the hub's `main` releases it

`v0` was moved by hand, and ADR-0003 and ADR-0009 treated that move as the control point before a hub change reached every child. In practice it followed `main` anyway, so the merge is now the release decision: when the brakes pass on a push to `main`, a job in the hub's CI moves `v0` to that commit. If the brakes fail, `v0` stays on the last good commit.

## Considered options

- **Keep moving `v0` by hand.** Rejected: it is a step to forget, and it added no check that the merge did not.
- **Point children at raw `main`.** Still rejected (ADR-0003): a red `main` would reach every child. `v0` carries only commits that passed the brakes.
- **Move `v0` only when files that children use change.** Rejected: a path filter that misses a file leaves children stale with no signal.
- **Hold breaking changes back with a label or automatic detection.** Rejected for now: with one active child, a written rule is enough.

## Consequences

- A breaking change must not merge to `main` until `v1` exists and the job targets it. Nothing enforces this.
- Rollback is a revert PR on `main`; `v0` rolls forward to the revert. Moving `v0` back by hand is undone by the next merge.
- Point tags (`v0.10.0`) are no longer cut: `main`'s history records every release.
- The job moves `v0` only while its commit is still the tip of `main`, so re-running an old run cannot move it backwards.
- The job uses the built-in `GITHUB_TOKEN` with write access on that job alone, not `FACTORY_PAT`.
- The local factory's end-to-end script stays manual and does not gate a release.
- `v0` moves more often, so local runs hit a cold hook cache more often, and the cache of a run in progress must outlive the move (amends ADR-0012).
