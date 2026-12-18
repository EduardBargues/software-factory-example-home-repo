# The Terraform child repo is parked

`software-factory-example-terraform` is parked until grill-bot and the hub have no major tickets pending. Its tickets and PRs were slowing work in the other two repos. While parked, it has no runtime or documentation dependency on the hub or grill-bot. Its agent workflows (explore, implement, review, auto-label, morning rebase) are disabled in GitHub; only its own brakes run. The hub no longer points at it, and grill-bot no longer polls it.

## Considered options

- **Rewrite the Terraform repo to stand alone** (inline the hub actions, drop `skills-lock.json`). Rejected: the work is thrown away when the repo rejoins the factory.
- **Archive the repo.** Rejected: unparking would mean unarchiving and re-wiring secrets for no gain over disabled workflows.

## Consequences

- Grill-bot's deploy work, which needs Terraform-built infra (ADR-0005: ECR and the Fargate service), is parked with it: grill-bot #31 and #32.
- ADR-0001's three-repo topology and ADR-0004's app↔terraform ticket edges don't apply while parked.
- The Terraform repo keeps its references to the hub (`@v0` actions, `skills-lock.json`). They are dormant because its workflows are disabled.
- **To unpark:** re-enable the workflows with `gh workflow enable`, restore the pointer in `CLAUDE.md`, `README.md` and `GLOSSARY-MAP.md`, add Terraform back to grill-bot's default repos, then mark this ADR superseded.
