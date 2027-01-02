# @@NAME@@

@@DESC@@

Part of a multi-repo software factory — see the hub:
<https://github.com/@@OWNER@@/software-factory-example-home-repo>.

## Local setup

```bash
./scripts/dev-setup.sh
```

Re-run it after the hub's `v0` tag moves: it clears pre-commit's cache so the Shared checks rebuild at the new `v0`.

## Brakes

Deterministic checks run via pre-commit (every brake at `git commit`) and the `brakes`
CI check:

- `ruff` (+`ANN`/`N`/`DTZ`/`C90`/`LOG`/`T20`), `ruff-format`, `gitleaks`, `bandit`,
  `vulture` (dead code), `actionlint`, `zizmor` (workflow security), `shellcheck`,
  `check-toml`/`check-json`, and the hub's Shared checks: the comment ban, the file-size
  cap, the per-file mutant cap and the test conventions.
- `mypy --strict`, `pytest` (+coverage), `diff-cover` (90% coverage of changed lines),
  `pip-audit`.

**Coverage ratchet:** `fail_under` in `pyproject.toml` is the overall-coverage floor;
the hub's `bump-coverage-baseline` hook raises it when coverage improves (and `pytest` blocks a drop), so
the bump rides the PR and only a merge updates `main`. The ratchet no-ops under `CI=true`,
so CI enforces the floor + patch bar but never edits files. It starts once the code has at
least 10 statements and stops at the 90% patch bar.

**Comment ban:** code comments are banned (hub ADR-0011). `.comment-baseline.json` is the
Lint baseline and starts empty, so any comment fails the `check-comments` hook.

**Package index:** `pyproject.toml` and `.config/pip/pip.conf` point uv and pre-commit at
public PyPI, so a token-gated global index can't block installs. `uv.lock` is hash-pinned.
