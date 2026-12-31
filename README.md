# software-factory-example-home-repo

The **home repo** for a multi-repo software factory — the hub that holds shared agent steering and points at the child repos; you run *interactive, cross-repo* agent sessions from here. It runs **automated checks** on its own code (pre-commit and CI) and a review run on each of its PRs; the rest of the factory pipeline lives in the child repos.

## What's here

- [`CLAUDE.md`](CLAUDE.md) — navigation pointers to the child repos + the working agreement.
- [`.claude/skills/`](.claude/skills/) — first-party shared skills, the single source of truth for the whole setup.
- [`.claude/settings.json`](.claude/settings.json) — versioned shared agent config (minimal in this iteration).
- [`GLOSSARY.md`](GLOSSARY.md) + [`GLOSSARY-MAP.md`](GLOSSARY-MAP.md) — shared factory vocabulary and the cross-repo index.
- [`docs/adr/`](docs/adr/) — system-wide decisions. [`docs/factory/SPEC.md`](docs/factory/SPEC.md) — the overall design + scaffolding plan.
- [`docs/factory/RUNBOOK.md`](docs/factory/RUNBOOK.md) — how to operate and debug a child repo's factory pipeline.
- [`docs/factory/NEW-REPO-CHECKLIST.md`](docs/factory/NEW-REPO-CHECKLIST.md) — reusable steps to stand up a new factory repo (labels, secrets, Claude credential, smoke test).
- [`scripts/new-factory-repo.sh`](scripts/new-factory-repo.sh) — automates that checklist's mechanical steps (scaffold from a stack template, branch protection, repo settings, labels); prints the secret and Claude credential steps.
- [`site/`](site/) — the [ticket records page](https://eduardbargues.github.io/software-factory-example-home-repo/), which shows the numbers of every child repo's finished tickets ([ADR-0024](docs/adr/0024-ticket-records-measure-the-factory.md)).
- [`templates/<stack>/`](templates/) — the **stack templates** a new child repo starts from.

## The repos

| Repo | Role |
|---|---|
| `software-factory-example-home-repo` | this hub — shared skills, docs, config, pointers |
| [`software-factory-example-grill-bot`](https://github.com/EduardBargues/software-factory-example-grill-bot) | the Python child: Slack grilling bot; escalates `needs-a-human` tickets to a Slack thread, then grill → to-spec → to-tickets ([ADR-0005](docs/adr/0005-slack-grilling-escalation.md)) |

> This iteration is Claude-only (`CLAUDE.md`, not `AGENTS.md`). Child repos load these skills at CI time from this repo at the `v0` pin — see [`docs/adr/0002-skills-runtime-checkout.md`](docs/adr/0002-skills-runtime-checkout.md).
