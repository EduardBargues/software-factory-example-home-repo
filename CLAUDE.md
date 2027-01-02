# software-factory-example-home-repo

The **home repo** for this software-factory setup: the hub holding shared skills, shared factory vocabulary, versioned agent config, and navigation pointers to the child repos. Run *interactive, cross-repo* agent sessions from here. Its own pre-commit hooks run the fast **automated checks** on hub code and its CI runs all of them, and every PR opened in it from one of its own branches gets a review run, but the rest of the autonomous factory (explore, implement and retro) lives in each child repo.

Read these before proposing changes, and use their terms exactly:

- [`GLOSSARY.md`](GLOSSARY.md) — shared, repo-independent factory vocabulary.
- [`GLOSSARY-MAP.md`](GLOSSARY-MAP.md) — index of the repos' glossaries and how they relate.
- [`docs/adr/`](docs/adr/) — system-wide Architecture Decision Records.
- [`CODING_STANDARDS.md`](CODING_STANDARDS.md) — the home repo's coding standards, which its review run enforces.
- [`docs/factory/SPEC.md`](docs/factory/SPEC.md) — the multi-repo design and scaffolding plan.
- [`docs/factory/RUNBOOK.md`](docs/factory/RUNBOOK.md) — how to operate and debug a child repo's factory pipeline.
- [`docs/factory/NEW-REPO-CHECKLIST.md`](docs/factory/NEW-REPO-CHECKLIST.md) — how to stand up a new factory child repo (labels, secrets, Claude credential, smoke test).
- [`docs/factory/ticket-quality.md`](docs/factory/ticket-quality.md) — what a good **ticket** is: shape (tracer bullet), size (one behaviour; simplest-first), anatomy (the required parts), parent (every ticket serves a goal), and the readiness ladder (drafted → ready-to-explore → ready-to-implement). Used when creating tickets (grilling, wayfinder, to-tickets) and enforced at the explore gate.

## Navigation pointers

The repos this setup touches. Each is expected as a sibling directory; **clone from the remote if missing**, and use a git **worktree** when several agents work the same repo at once. Read a child repo's own `CLAUDE.md` before changing it. The Terraform child (`../software-factory-example-terraform`) is **parked**: leave it out of cross-repo work ([`docs/adr/0013-terraform-child-parked.md`](docs/adr/0013-terraform-child-parked.md)).

- **Grill-bot (`software-factory-example-grill-bot`)**: the Python child, a Slack grilling bot — convenes a `needs-a-human` ticket in a Slack thread, then runs grill → to-spec → to-tickets back into the factory ([`docs/adr/0005-slack-grilling-escalation.md`](docs/adr/0005-slack-grilling-escalation.md)). Path: `../software-factory-example-grill-bot`. Clone from `https://github.com/EduardBargues/software-factory-example-grill-bot.git` if missing.

## Shared skills

First-party skills in `.claude/skills/` are the single source of truth for the whole setup. Child repos load them at CI time from this repo at the `v0` pin, the same ref as the hub workflows and task prompts (see [`docs/adr/0002-skills-runtime-checkout.md`](docs/adr/0002-skills-runtime-checkout.md)); interactive sessions here use them directly. Any `course-*` skills stay git-ignored.

## Local factory

The local factory **engine** lives in [`sandcastle/`](sandcastle/) — hub-owned, pulled by each child at `@v0` into `~/.factory/sandcastle/<ref>/`, the local analogue of shared skills ([`docs/adr/0009-local-runner-hub-pull-at-ref.md`](docs/adr/0009-local-runner-hub-pull-at-ref.md)). A developer runs it in any child (macOS) with a single command, `./.sandcastle/start.sh`. See [`sandcastle/README.md`](sandcastle/README.md).

## Working agreement

- Look up every fact yourself (filesystem, `git`, `gh`). Bring decisions, not raw dumps.
- Use subagents for exploration (reading another repo, mapping unfamiliar code) and for automated review; keep the main context for decisions and edits.
- Adding, retitling or superseding an ADR also updates `site/map/adrs.ts`, and every ADR that isn't superseded is linked from a node in `site/map/nodes.ts` or `site/map/local-nodes.ts`, or from the release panel, or CI's site tests fail.
- A hub commit runs only the fast **automated checks**, not the test suites. Before you finish, run all of them once, test suites included, as CI does: `uv run pre-commit run --all-files --hook-stage manual`. It needs `npm ci` in `sandcastle/`. For the Python suite alone: `uv run pytest -n auto`. After a Python or engine change, then grade its tests with `uv run mutation-run`, except in a factory review run, which runs no mutation tool.
- Opening a PR here, and each later push to it, starts a review run, which pushes its fixes and posts the review report: don't run `/review` on it by hand. Wait for the report before merging; a `review:changes-required` PR is back in draft. To review again without a push, apply `agent:review`, removing it first if the PR already has it.
- File each ticket in the GitHub Issues of **the repo it changes**, the hub included (ADR-0004).
- A merged PR is done. Don't check what automation does next (closing the issue, moving `v0`, CI on `main`) unless asked.
- Every ticket has a parent **goal** or **milestone**. When work is too small to deserve a goal, **fix now**: include it in the current work, or hand it off to a new session.
- This iteration is Claude-only: steer with `CLAUDE.md`, not `AGENTS.md`. Genericising to `AGENTS.md` is a later iteration.
