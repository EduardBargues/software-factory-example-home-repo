# `.sandcastle/` — local factory runner (seed)

This repo runs the factory's **explore** task locally, in `@ai-hero/sandcastle`'s macOS
**Seatbelt** sandbox, **coexisting** with the cloud runner. Almost nothing lives here: the
runner **engine** *and* the **onboarding** are **pulled** from the hub at a moving tag (`@v0`)
into a shared per-ref cache (`~/.factory/sandcastle/<ref>/`) the first time you run it. This
repo carries only a ~30-line bash **seed** (`start.sh`) plus your per-dev credential — the
super-thin shape decided in
[ADR-0010](https://github.com/EduardBargues/software-factory-example-home-repo/blob/main/docs/adr/0010-local-factory-super-thin-seed.md).
See the hub's
[`sandcastle/README.md`](https://github.com/EduardBargues/software-factory-example-home-repo/blob/main/sandcastle/README.md)
for how the pull-at-ref rail works (home-repo #28/#36; grill-bot wayfinder T2 #54).

## Start it — one command

```bash
./.sandcastle/start.sh
```

That's the whole setup. `start.sh` is the **seed**: it does the irreducible preflight (macOS,
`git`, Node ≥ 24), pulls the engine from the hub at `@v0`, and hands off to the pulled
**entrypoint**, which walks you through the one-time credential and `gh` auth, then starts the
poller. It's safe to re-run any time — every step is a no-op once it's done. Pass `--once` for a
single pass, or `--setup` to set up without launching.

What lives here (the thin, stable parts):

- **`start.sh`** — the ~30-line bash **seed**: preflight → pull the engine at `@v0` → hand off.
  The onboarding and the engine are **pulled**, not copied, so they can't drift. Don't fork it.
- **`.env`** — your sandbox credential, **gitignored**, **per-dev** (written on first run). Never shared.

*(The explore prompt is **hub-owned and pulled**, not carried here: it lives once in the hub at
`prompts/python/explore.prompt.md` and rides the same `@v0` pull as the engine
([home-repo #37](https://github.com/EduardBargues/software-factory-example-home-repo/issues/37); ADR-0007 / ADR-0010).
The super-thin footprint is `{ start.sh, .env, .gitignore }`.)*

## Or drive it manually

Everything goes through the one seed; it passes your arguments to the engine:

```bash
./.sandcastle/start.sh explore <issue-number>                    # DRY RUN: prints the verdict, posts nothing
./.sandcastle/start.sh explore <issue-number> --post             # also comments, applies sf:local + verdict:*, and agent:implement on easy-call (not for protected paths)
./.sandcastle/start.sh explore <issue-number> --repo owner/name  # cross-repo

./.sandcastle/start.sh poll                      # watch this repo every 60s; Ctrl-C to stop
./.sandcastle/start.sh poll --interval 120       # poll every 120s
./.sandcastle/start.sh poll --once               # single pass (testing / a cron tick), then exit
```

- Default `explore` is a **dry run** so a human reviews the AI verdict before it posts.
- `--post` applies the owner/provenance label `sf:local` + the matching `verdict:*` label. On
  `easy-call` it also applies `agent:implement`, so the poller goes on to implement, unless the
  change touches a protected path: a human builds that.
- The **poller** reacts to a human applying `sf:local` + `agent:explore` (route a ticket here
  by applying `sf:local`); dedup is the `verdict:*` label; blocked tickets are skipped until their blockers close.

## Auth — a token in the environment, not your Keychain

The Seatbelt sandbox gets a fresh `$HOME` and can't read your macOS Keychain, so your `claude`
login doesn't carry in. Onboarding asks which one to use and stores only it in `.sandcastle/.env`
(gitignored; `chmod 600`); `./.sandcastle/start.sh --setup` switches it:

- **`CLAUDE_CODE_OAUTH_TOKEN`** — subscription; generate with `claude setup-token`. The default.
- **`ANTHROPIC_API_KEY`** — API billing.

Source it from your secret manager — **never hardcode or commit it**.
