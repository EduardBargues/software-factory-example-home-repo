# ADR-0009 — Local factory engine: hub-owned, pulled at a moving tag

- **Status:** Accepted
- **Date:** 2026-12-09
- **Refined by:** [ADR-0010](0010-local-factory-super-thin-seed.md) (the seed is pushed thinner still; onboarding + prompt move into the pulled engine)

## Situation

The factory now has a **local** runner — a developer can run a factory **task** (piloted on
**explore**) on their own machine in `@ai-hero/sandcastle`'s macOS Seatbelt sandbox, coexisting
with the cloud runner (grill-bot wayfinder map
[#49](https://github.com/EduardBargues/software-factory-example-grill-bot/issues/49)). The pilot
built the engine as files committed inside grill-bot (`.sandcastle/run-explore.mjs`,
`poll-explore.mjs`, `package.json` + lock). But the map's destination is an engine **any factory
repo can adopt**, and an engine living only in grill-bot contradicts the whole DRY-the-pipeline
premise (ADR-0003): every repo would **copy** the files in and they would drift. We must decide
how a shared local factory engine is distributed. Decided in grill-bot T2
[#54](https://github.com/EduardBargues/software-factory-example-grill-bot/issues/54); built in
home-repo [#28](https://github.com/EduardBargues/software-factory-example-home-repo/issues/28).

## Options

- **(a) Copy-in (status quo).** Each repo vendors the engine files. Works immediately, but
  reintroduces hand-maintained duplication and drift — the exact problem ADR-0002/0003 solve for
  skills and CI.
- **(b) Pull-at-ref.** The engine lives **once in the hub**; each child carries only a thin
  **seed** + per-repo config and *pulls* the engine at run time into a shared per-ref cache. The
  local analogue of `load-shared-skills` (ADR-0002) and the reusable workflows (ADR-0003).
- **(c) Publish the engine to a registry (npm).** True package semantics, but adds a publish
  pipeline and a second supply-chain surface for a tool we already host in a public repo.

## Choice

**(b) Pull-at-ref.** The **hub is the single source of truth** for the local factory engine
(`sandcastle/`: `run-explore.mjs`, `poll-explore.mjs`, `bootstrap.mjs`, `package.json` + lock,
README). Each child carries only:

- a thin **seed** `.sandcastle/sandcastle.mjs` — knows the hub + ref, pulls the engine, delegates
  (the local mirror of a caller workflow's one `uses: …@v0` line);
- per-repo config: the credential (`.env`, gitignored, **per-dev**, never shared) and — for now —
  the prompt (`explore.prompt.md`, a seam owned by T4
  [#52](https://github.com/EduardBargues/software-factory-example-grill-bot/issues/52)).

On first use the seed clones the hub into a **per-ref cache** `~/.factory/sandcastle/<ref>/` and
`bootstrap.mjs` runs `npm ci` **once** (guarded by a lockfile-hash stamp), reused across repos and
across poller ticks. The engine is repo-agnostic: the seed passes the target repo and config dir
via the environment (`SANDCASTLE_TARGET_REPO`, `SANDCASTLE_CONFIG_DIR`).

**Pin at a moving major tag `@v0`** — **not** raw `main`, **not** a SHA lockfile — the same pin
the reusable workflows use (ADR-0003). The pin is a `HUB_REF` constant **in the seed**; there is
**no new lockfile** to bump. A backward-compatible engine fix moves `v0` and every child inherits
it with no child-side change; a breaking change cuts `v1`, adopted per child.

## Why

- **One source of truth, no duplication** — the engine is authored once; a fix lands once and
  every child inherits it at the pin. The same benefit ADR-0003 cites for `run-agent`, now for the
  local factory engine. It is a **rail** the later local implement/review tasks (grill-bot T6/T7) ride,
  not a one-off.
- **A moving tag, not `main`, specifically because of `npm ci`.** The engine's npm **lifecycle
  scripts run un-sandboxed on the host** (before any Seatbelt boundary exists). The dependency tree
  must therefore come from a **reviewed, tagged** ref — a release boundary — never raw `main`.
- **Not a SHA lockfile** — a moving tag delivers *auto-latest with no child-side bump* while still
  bounding the blast radius to a reviewed release; a SHA pin would make every engine fix a manual
  bump in every child, the drift we are removing.
- The hub is **public**, so the pull needs no token (same as ADR-0002).

## Consequences

- The hub gains a top-level `sandcastle/` engine and a `sandcastle/seed/` template;
  `scripts/new-factory-repo.sh` seeds `.sandcastle/` into every new child, so new repos are born
  thin. grill-bot is migrated from owning the files to the seed shape as the first consumer (#28).
- **Releasing an engine change requires moving `v0`** to the hub commit — an outward-facing action
  that rewrites what every child pulls (ADR-0003's release discipline). Children do not pin a SHA,
  so there is no per-child bump; the trade is that the release step is the control point.
- **The home repo stays CI-free** (ADR-0001): it only *hosts* the engine; nothing runs on the
  hub's own events. _(Amended by ADR-0001's 2026-12-30 note: the hub's CI and review run do run
  on its own events, but the local factory still never does.)_
- **Credentials never centralize** — the `.env` token stays per-dev and gitignored; only the
  engine code is shared.
- **Clean seams, deliberately out of scope:** prompt sourcing (hub per-stack prompts at
  `prompts/<stack>/…` + the `skills-lock.json` → `factory-lock.json` rename) is **ADR-0007 / T4
  #52**; the cloud `skip-if-sf:local` coexistence guard is T10/T11. This ADR covers only the
  pull-at-ref distribution of the local engine.

> **Update (ADR-0019):** `v0` is no longer moved by hand. A merge to the hub's `main` that passes the brakes moves it, so the control point is the merge.
