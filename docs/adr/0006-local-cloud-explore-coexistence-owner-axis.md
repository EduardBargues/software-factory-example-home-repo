# Local/cloud explore coexistence via an owner-label axis

**Status:** accepted

A factory repo can now run the **explore** task two ways — the existing cloud runner (GitHub Actions on the `agent:explore` label) and a new local runner (a sandcastle Seatbelt sandbox, polled on the developer's workstation). With both live, a single ticket must be handled by **exactly one** of them. We route ownership with a dedicated **owner-label axis** — `sf:local` / `sf:github` — kept orthogonal to the `agent:explore` **stage** trigger: the owner label says *who runs it*, the stage label says *what to run*. `sf:local` is human-applied to send a ticket to the local runner (and doubles as its verdict provenance); `sf:github` is cloud-stamped by the run (no owner label defaults to cloud, so it is never hand-applied). The local poller acts only on `sf:local` + `agent:explore`; the cloud explore gate gains a backward-compatible **skip-if-`sf:local`** guard so it steps aside when local owns the ticket.

## Considered options

- **Model X — trigger label is the owner (rejected).** Give the local runner its own trigger label (`sf-local:explore`) distinct from `agent:explore`; ownership is implicit in which trigger you apply. Needs **zero** cloud changes, which is attractive. Rejected because ownership is implicit rather than an explicit axis, the trigger name (`sf-local:explore`) collides visually with the `sf:local` provenance label, and it needs five labels (two triggers + two provenance + verdict).
- **Model Y — explicit owner axis (chosen).** One shared stage trigger (`agent:explore`) plus an explicit `sf:local`/`sf:github` owner axis that also serves as provenance. More intuitive to explain (WHO × STAGE) and fewer labels, at the cost of a small cloud-gate edit.

## Consequences

- **The cloud gate is no longer strictly "untouched."** This repo's standing coexistence rule was "cloud path untouched by default." Model Y consciously overrides that — but minimally: the guard only ever *adds a skip* and never changes what a cloud run does. A plain `agent:explore` with no owner still runs on cloud exactly as before (no owner = cloud default), so existing tickets and sibling repos are unaffected until they opt in with `sf:local`.
- **The guard is standardized here, in the hub.** It lives in the shared reusable explore logic, not hand-patched into any one repo, so each factory repo stays a clean copy-in.
- **Owner doubles as provenance.** `sf:local`/`sf:github` carry both "who owns/runs this" (input) and "whose verdict this is" (output); there is deliberately no separate provenance label family.
- **Ordering caveat.** Apply the owner label *before* the stage label: the cloud gate reads current labels at run time, so labelling owner-first closes a sub-second race where cloud could boot before `sf:local` lands. Contradictory owners resolve in favour of `sf:local` (the guard makes cloud step aside).
- **Scope.** Applies to the explore stage during the local-runner pilot. Implement/review remain cloud-only (no local counterpart yet); the same owner-axis pattern extends to them when local versions are built. _(Update, ADR-0031: local implement and review exist now, and `sf:local` routes them too.)_

See the wayfinder decision: software-factory-example-grill-bot#51 (T3 · Coexistence discipline).
