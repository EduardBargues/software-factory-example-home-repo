# ADR-0010 — Local factory: a super-thin seed, everything else pulled

- **Status:** Accepted
- **Date:** 2026-12-09
- **Refines:** [ADR-0009](0009-local-runner-hub-pull-at-ref.md)

## Situation

ADR-0009 made the local factory's engine hub-owned and pulled at a moving tag (`@v0`), with
a thin child **seed**. Piloting it on grill-bot showed the seed was still too fat: a copied
`sandcastle.mjs`, a ~160-line `start.sh` onboarding script, **and** a copied
`explore.prompt.md`. Copied files **drift** — exactly what pull-at-ref exists to prevent — so
every onboarding improvement would strand stale copies in every repo. We push the ADR-0009
principle to its limit: **pull everything that can be pulled; copy only the irreducible.**

## Decision

A child repo carries only a **super-thin bash seed** plus per-dev config — nothing else.

- **Copied footprint = `{ .sandcastle/start.sh, .env, .gitignore }`.** `start.sh` (~30 lines)
  is the whole **local factory seed**: macOS guard → verify `git` + Node ≥ 20.12 exist → fetch
  the engine into the **per-ref cache** (`~/.factory/sandcastle/<ref>/`) at `@v0` → `exec` the
  pulled entrypoint with the target repo + config dir. `sandcastle.mjs` **dissolves**: its pull
  logic folds into the seed, its delegation into the engine.
- **Pulled (auto-updates at `@v0`):** the engine, the onboarding logic (credential walkthrough,
  `gh` auth, label provisioning, launch), and the **explore prompt**.
- **The only irreducibly-copied thing is the bash preflight** — you cannot check "is Node
  installed?" *inside* a Node script — so that one tiny step stays local; all evolving logic
  rides `@v0`.
- **Distribution = update.** One idempotent hub script, `scripts/setup-local-factory.sh <repo>`,
  **installs if absent, refreshes if present** (parallel to `new-factory-repo.sh`): copies the
  seed from `@v0` for reproducibility, auto-clones the public hub if the sibling is missing,
  provisions labels, then hands off to `start.sh` (`--no-run` to stop after install).

## Why

- **No drift, by construction.** The one benefit ADR-0009 cited — a fix lands once and every
  child inherits it — now covers the *whole* onboarding, not just the engine. The super-thin
  seed is small and stable enough that it almost never needs a refresh; when it does, the
  idempotent installer is the one manual step.
- **A moving tag, not a SHA** (unchanged from ADR-0009): auto-latest with a reviewed release
  boundary, and a safe `npm ci` (lifecycle scripts run un-sandboxed, so the dep tree must come
  from a tagged ref).

## Consequences

- **The explore prompt is pulled**, not copied — hosted at hub `prompts/python/explore.prompt.md`
  with `stack` **hardcoded to `python`** for now. This realizes the *pull* half of
  [ADR-0007](0007-hub-owned-per-stack-task-prompts.md) and **shrinks T4
  [#52](https://github.com/EduardBargues/software-factory-example-grill-bot/issues/52)** to:
  read `stack` from `factory-lock.json`, add `prompts/terraform/…`, and do the
  `skills-lock.json`→`factory-lock.json` rename (the privileged-rail change stays its own ticket).
- **Labels** (`sf:local` / `sf:github` / `verdict:*`) are provisioned from **one shared
  definition** by both `setup-local-factory.sh` and `new-factory-repo.sh`, closing the gap where
  a new repo couldn't be driven.
- **Credentials stay per-dev** (`.env`, gitignored) and the runner stays **macOS-only** (Seatbelt)
  — both unchanged from ADR-0009.
- **Migration:** grill-bot's `.sandcastle/` drops from 7 files to `{ start.sh, .env, .gitignore }`;
  the onboarding logic and prompt move into the hub engine. ADR-0009's shape is superseded in
  *degree* (how thin), not in *principle* (pull-at-ref).
