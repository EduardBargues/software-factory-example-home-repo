# ADR-0004 — Cross-repo ticketing: app-repo-centric, native sub-issues + dependencies, no orchestrator

- **Status:** Accepted
- **Date:** 2026-11-23

## Situation

Work spans the app and terraform repos, and some tickets depend on others across
that boundary (e.g., an app feature needs a new terraform module first). We need to
control cross-repo dependencies and coordinate multi-repo efforts — without breaking
the per-repo factory trigger model (each factory's `auto-label → explore → …` fires
on *its own* repo's issues).

## Options

- **(a) Central ticket queue + orchestrator** — all tickets in the hub; a dispatcher pushes work into the children. Powerful, but a large build and it fights the per-repo trigger model.
- **(b) Home-repo map issue** — a `wayfinder:map` issue in the hub parents the child tickets. Works, but adds a coordination artifact where the app issue already is one.
- **(c) App-repo-centric, native cross-repo primitives** — tickets originate in the child repos; cross-repo coordination uses GitHub's native cross-repo sub-issues + dependencies, anchored on the originating issue.
- **(d) One ticket tracker for every repo** — Matt Pocock's *Software Factories for Real Engineers* course keeps all tickets in a single tracker. Rejected (amended 2027-01-02): most companies' teams manage many repos across many ticket trackers, so the factory meets tickets where each repo's team already keeps them.

## Choice

**(c).** Confirmed facts: GitHub's **sub-issues** and **issue dependencies** are GA
and work **across repos of the same owner** (keyed by global issue id; driven via
`gh`/API with issue URLs — the web "blocked by" picker is same-repo-biased, so use
the CLI/API).

- **Entry** — a cross-repo ticket is born in a **child repo** (the **app repo** by default; it carries the requirement, infra serves it). Every ticket is filed under a goal, and work too small for one is fixed without a ticket (amended 2026-12-27; a one-off used to go straight in); a human starts it with `agent:explore` (amended by ADR-0020; `auto-label` used to start it); coordinated/cross-repo work goes through a **map**.
- **Escalation** — when a ticket needs human thinking (`needs-a-human`), a **grilling/wayfinder session is launched from the hub's harness** (shared skills); it decomposes the work. (ADR-0005 refines *how*: the session is convened in Slack by the grill-bot, which writes the spec + tickets back automatically.)
- **Coordination** — **native cross-repo sub-issues** (`gh issue create -R <repo> --parent <url>`) and **native cross-repo `blocked-by`** (`gh issue edit <blocked> --add-blocked-by <url>`), anchored on the originating app issue. The **Map**, when used, is a `wayfinder:map` issue in the **originating repo**, not the hub.
- **Gating** — the factory respects a blocker via a **deterministic blocked-check in `explore`**: if the ticket has an open blocker, `explore` skips the agent run, comments the blockers, and does not auto-chain. When a blocker closes, a human **pulls the frontier** (re-applies `agent:explore`). **Update (#352):** cloud implement also checks for open blockers before its agent starts. It names them in its comment, and fails when it can't read them.
- **Each repo keeps its own tickets**, the hub included: the hub's tickets are about the hub (amended 2027-01-02; the hub used to hold no tickets).

## Consequences

- **No orchestrator and no scheduled "promoter"** — dependency sequencing past the first auto-start is human-pulled. Deferred as a future Software-Factory-Part-2 step.
- **No spanning GitHub Project** in v1 — a Project can hold both repos' issues and renders the sub-issue hierarchy, but has **no native dependency field** (would need a sync script), so it's deferred as an additive board.
- Cross-repo dependencies must be created via `gh`/API (URLs), not the UI picker; **verify on first real use** (UI/edge maturity is thinner than the API).
- Sub-issues are a tree (one parent, 8 deep, 100 wide); a second cross-repo edge uses a dependency or a reference, not a second parent.
- The `wayfinder` skill and each repo's `issue-tracker.md` are updated for cross-repo maps, children, blocking, and the frontier query.
