# Code comments are banned; enforced by a Shared check with a Lint baseline

Comments let agents keep hacky code alive: an **Excuse** next to a hack lets it survive and spread, and long explanatory comments rot into **Stale** ones. So every code comment in every repo, docstrings included, is banned, with no exception for "good" comments. The ban is enforced by the home repo's comment check, a **Shared check** that each repo runs from pre-commit, against a committed **Lint baseline** that may only go down. The **Lint rule ratchet** works existing comments down to zero, one file per run.

## Considered options

- **Allow a `WHY:` prefix for decision records.** Rejected: agents would fill the codebase with `WHY:` comments. Revisit only if a total ban proves unworkable.
- **A prose rule in coding standards.** Rejected: the check enforces the whole rule, so a prose rule would be redundant.
- **A reusable CI workflow next to the pre-commit hook.** Dropped: CI already runs `pre-commit run --all-files`, so a second route would duplicate the check.

## Consequences

- **Where a decision record goes** (the first that fits): an ADR when the decision is hard to reverse, surprising without context and the result of a real trade-off; then the code itself (a name, a type, or a test that pins the behaviour); then the commit message or PR body; otherwise it is deleted. When a comment fits several categories, the first match wins: Excuse > Decision record > Stale > Tautology. Every Excuse gets a `tech-debt` issue for its hack.
- **The exemption list is closed:** tool directives (their own syntax only, so any prose after them counts), licence/SPDX headers, a `# /// script` metadata block (PEP 723) that opens a Python file, after an optional shebang (every line in it is skipped, because `uv` reads it), and the `# vN` version that ends a SHA-pinned `uses:` line, which Dependabot and zizmor read (#97). Adding a directive takes a reviewed hub change with a test. The tool directives include the mutation tools' two (ADR-0021): `// Stryker disable next-line <mutators>: <reason>`, whose reason after the colon is part of its syntax and required, and `# pragma: no mutate`.
- **Children pin the hub hook at `rev: v0`** and accept pre-commit's mutable-ref warning. Each repo's setup refreshes the hook cache when `v0` moves.
- **The baseline is exact.** The hook lowers it locally and fails once. CI never writes it. A count raised above the base commit's baseline fails.
