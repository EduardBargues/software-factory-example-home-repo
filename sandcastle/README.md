# `sandcastle/` — hub-owned local factory runner engine

The **single source of truth** for the factory's local runner. It runs a factory **task**
(today: **explore**) on a developer's machine via
[`@ai-hero/sandcastle`](https://github.com/mattpocock/sandcastle)'s native macOS **Seatbelt**
sandbox — **coexisting** with the cloud runner, not replacing it. Piloted on grill-bot
(wayfinder [#49](https://github.com/EduardBargues/software-factory-example-grill-bot/issues/49)),
generalised here by [#28](https://github.com/EduardBargues/software-factory-example-home-repo/issues/28)
(decision: grill-bot [T2 #54](https://github.com/EduardBargues/software-factory-example-grill-bot/issues/54)).

## Pull-at-ref — the local analogue of `load-shared-skills`

The engine lives **once, here**. Each child repo carries only a thin **seed**
(`.sandcastle/sandcastle.mjs`) plus per-repo config; it *pulls* this engine at run time — the
local mirror of how a child's CI pulls shared skills at a pinned ref (ADR-0002) and shared
workflows at a moving tag (ADR-0003). A fix here lands **once** and every child inherits it.

```
child repo                         the seed pulls …          shared per-ref cache
.sandcastle/sandcastle.mjs  ──  git fetch hub @v0  ──▶  ~/.factory/sandcastle/v0/
.sandcastle/explore.prompt.md                             └ sandcastle/  (this dir)
.sandcastle/.env  (per-dev)                                  ├ bootstrap.mjs   npm ci once
                                                             ├ run-explore.mjs  the engines
                                                             └ poll-explore.mjs
```

- **Pinned at a moving tag `@v0`**, never raw `main` and never a SHA lockfile (grill-bot T2
  decision 2). `@v0` gives *auto-latest with no child-side bump* while keeping a **release
  boundary**, **reproducibility**, and a **safe `npm ci`**: npm lifecycle scripts run
  **un-sandboxed on the host**, so the dependency tree must come from a **reviewed, tagged
  ref**. The pin is a `HUB_REF` constant in the seed — there is **no new lockfile** to bump.
- **Per-ref cache** at `~/.factory/sandcastle/<ref>/`: cloned + `npm ci`'d **once**
  (`bootstrap.mjs`, guarded by a lockfile-hash stamp), then reused across repos and across
  poller ticks. Different refs never clash.

## How a child invokes it

**The easy path for a developer** — one command, zero prior knowledge, from the child repo:

```bash
./.sandcastle/start.sh        # checks tools + credential, installs what's missing, starts the poller
```

`start.sh` (seeded alongside `sandcastle.mjs`) is the onboarding wrapper: it verifies `git` /
Node ≥ 20.12 / `gh`, walks the one-time sandbox credential, self-heals the seed from the hub if
missing, then launches `poll`. Idempotent — safe to re-run. `--once` / `--setup` supported.

Under the hood it goes through the seed. The seed sets two env vars the engine reads, so the
engine is repo-agnostic:

| env | meaning | default |
|-----|---------|---------|
| `SANDCASTLE_TARGET_REPO` | the repo to run the task on (git root) | `cwd` |
| `SANDCASTLE_CONFIG_DIR`  | the child's `.sandcastle/` — holds `.env` + the prompt | `<target>/.sandcastle` |
| `SANDCASTLE_PROMPT`      | explicit prompt file (the [T4 #52](https://github.com/EduardBargues/software-factory-example-grill-bot/issues/52) seam) | `<config>/explore.prompt.md` |

The dispatcher maps a task to its engine:

```bash
node bootstrap.mjs explore <issue-number> [--post] [--repo owner/name]
node bootstrap.mjs poll    [--interval 60] [--once] [--repo owner/name]
```

- **`explore`** → `run-explore.mjs`. Default is a **dry run** (prints the verdict, posts
  nothing) so a human reviews the AI verdict first. `--post` comments the verdict and applies
  the owner/provenance label `sf:local` plus the matching `verdict:*` label (swap-don't-stack).
  It **never** applies `agent:implement` — that would trip the live cloud implementer
  (coexistence, T3 #51).
- **`poll`** → `poll-explore.mjs`. Outbound `gh` poll (no inbound exposure; not a webhook /
  self-hosted runner). Each tick it finds open `sf:local` + `agent:explore` issues with no
  `verdict:*` and runs explore (auto-posting). Dedup = the `verdict:*` label; blocked issues
  (open dependency blockers, ADR-0004) are skipped silently and self-heal once blockers close.

## Auth — a token in the environment, not your Keychain

The Seatbelt sandbox gets a fresh `$HOME` and **cannot reach the host macOS Keychain**, so an
interactive `claude` subscription login does **not** carry into the sandbox. Provide a token
via the environment instead (sandcastle's documented path), exactly one of:

- **`CLAUDE_CODE_OAUTH_TOKEN`** — uses your Claude **subscription**; generate with `claude setup-token`.
- **`ANTHROPIC_API_KEY`** — API billing.

Put it in the child's `.sandcastle/.env` (gitignored; `chmod 600`) or export it in your shell.
Source it from your secret manager — **never hardcode or commit it**. Credentials are
**per-dev**; they are never shared or pulled from the hub.

## ⚠️ Dependency note (supply-chain)

The package is **`@ai-hero/sandcastle`** (Matt Pocock's "AI Hero" org; repo
`github.com/mattpocock/sandcastle`; `npm audit` → 0 vulnerabilities). Do **not** install the
bare name **`sandcastle`** — that is an unrelated, abandoned 2013 package that pulls
`lodash@2.4.2` and carries a **critical command-injection + prototype-pollution** advisory.
Name collision; verify the scope. This is why the engine (and its lockfile) is pulled from a
reviewed, tagged ref.

## Faithful to the cloud explore task

Mirrors each child's `.github/workflows/agent-explore.yml`: model `claude-haiku-4-5-20251001`,
`--permission-mode plan`, allowed `Read Grep Glob`, disallowed
`Bash Edit Write WebFetch WebSearch NotebookEdit`, input `.factory/ticket.md`
(`# Ticket #<n>` / `## Title` / `## Body`), output posted as an issue comment plus `sf:local`
+ `verdict:*` labels. Isolation: a fresh named-branch git worktree (under the target repo's
`.sandcastle/worktrees/`), never the live working dir.
