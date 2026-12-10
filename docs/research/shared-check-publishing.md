# Research: how the home repo publishes a Shared check

Resolves #46 (map #44, decisions in #43, items 11–16). Research only; this branch is never merged.

## Answer

Package the home repo root as one tiny pip-installable Python project (`pyproject.toml`). Each Shared check is a `console_scripts` entry point, and each one gets a hook in `.pre-commit-hooks.yaml`. The same package serves CI. The reusable workflow `comment-check.yml` checks out the hub **at its own commit** (`job.workflow_repository` / `job.workflow_sha`), `pip install`s it and runs the same entry point. The baseline path is an argument, `--baseline`, that defaults to `.comment-baseline.json` in both routes, so a child that uses the default configures nothing.

What I proved locally with `pre-commit try-repo` against a stub hook in this worktree (pre-commit 4.2.0):

- `language: python` with a root `pyproject.toml` and a `[project.scripts]` entry works. Packages under `checks/` install and run.
- The hook runs with **cwd = the consumer repo root**, so the relative `--baseline=.comment-baseline.json` resolves against the child. A per-file baseline count was honoured: a file under its count passed, and a file over its count failed with exit 1.
- `additional_dependencies` inside `.pre-commit-hooks.yaml` was accepted, even though the docs list it only as a config-side key. Prefer `[project] dependencies` anyway (see below).
- `rev: v0` gives a **warning on every run**: *"The 'rev' field … appears to be a mutable reference (moving tag / branch). Mutable references are never updated after first install and are not supported."* (`pre-commit validate-config`). See Caveats.
- The hook install has to download the **build backend** (`setuptools`) from a package index, because pip builds in isolation. On a machine whose global pip config points at a token-gated private index, the install failed until the index was pointed at public PyPI. Grill-bot already sets `PIP_CONFIG_FILE=.config/pip/pip.conf` (public PyPI) in CI. Every consumer of the hook needs the same setup.

## Requirements from the pre-commit docs

- *"The hook repository must be installable via `pip install .` (usually by either `setup.py` or `pyproject.toml`)."* The installed package provides the executable named in `entry`, usually through `console_scripts`. So a root `pyproject.toml` is **required**. A bare script at `checks/common/check_comments.py` is not enough for `language: python`.
- Dependencies: anything in `[project] dependencies` is installed into the hook's isolated venv. `additional_dependencies` is the consumer-side escape hatch. Decision 11's tokenizer is the stdlib `tokenize`/`ast`, and TOML parsing is the stdlib `tomllib`, so the check needs **no third-party dependencies**. Keep it that way: fewer supply-chain/CVE checks, and a faster install.
- `args` in the child's config **replace** the manifest's `args`; they are not appended. `files`, `exclude` and `types_or` filter which staged files are passed as arguments.
- The alternative `language: script` (renamed `unsupported_script` in pre-commit 4.4.0) runs a path inside the hook repo without a venv or packaging. Rejected: it is marked unsupported, it relies on the system interpreter, and it cannot carry dependencies.

## Minimal files

All examples are comment-free, since the ban applies to them too.

### Home repo: `pyproject.toml` (root)

```toml
[build-system]
requires = ["setuptools>=77"]
build-backend = "setuptools.build_meta"

[project]
name = "factory-checks"
version = "0.0.0"
requires-python = ">=3.12"
dependencies = []

[project.scripts]
check-comments = "checks.common.check_comments:main"

[tool.setuptools.packages.find]
include = ["checks*"]
```

`checks/__init__.py` and `checks/common/__init__.py` are empty files. The same `pyproject.toml` can also hold the home repo's ruff/mypy config (decision 15). `version` stays static, because consumers pin by git ref, not by package version.

### Home repo: `.pre-commit-hooks.yaml`

```yaml
- id: check-comments
  name: check comments
  entry: check-comments
  language: python
  types_or: [python, shell, yaml, toml, javascript]
  args: [--baseline=.comment-baseline.json]
```

`types_or` only narrows which files pre-commit passes in. The script must also **filter by suffix itself**, so that CI, which passes every tracked file, gets the same file set. Watch out for `.mjs`: confirm that `identify` tags it `javascript`, or add `files: \.mjs$` to the hook.

### Child: `.pre-commit-config.yaml` entry

```yaml
  - repo: https://github.com/EduardBargues/software-factory-example-home-repo
    rev: v0
    hooks:
      - id: check-comments
```

To use a non-default baseline path, add `args: [--baseline=path/to/baseline.json]` to the hook. Because `args` replace the manifest's, the whole flag has to be repeated.

### Home repo: `.github/workflows/comment-check.yml` (reusable)

```yaml
name: comment-check

on:
  workflow_call:
    inputs:
      baseline:
        type: string
        default: .comment-baseline.json

permissions:
  contents: read

jobs:
  comment-check:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262
        with:
          persist-credentials: false

      - uses: actions/checkout@11d5960a326750d5838078e36cf38b85af677262
        with:
          repository: ${{ job.workflow_repository }}
          ref: ${{ job.workflow_sha }}
          path: .factory-hub
          persist-credentials: false

      - uses: actions/setup-python@<sha>
        with:
          python-version: "3.12"

      - name: Install the Shared checks at the hub's own commit
        env:
          PIP_INDEX_URL: https://pypi.org/simple
        run: python -m pip install ./.factory-hub

      - name: Check comments against the Lint baseline
        env:
          BASELINE: ${{ inputs.baseline }}
        run: git ls-files -z | xargs -0 check-comments --baseline "$BASELINE"
```

- **Same ref, no extra input:** `job.workflow_repository` and `job.workflow_sha` are, per GitHub's contexts reference, "the `owner/repo` of the repository containing the workflow file that defines the current job" and "the commit SHA of the workflow file that defines the current job". For a reusable workflow, they point at the reusable file itself, so `@v0` resolves to one commit and the script comes from that same commit. GitHub's docs show this exact checkout pattern. The `job` context is only allowed in `steps.*` keys (not GHES). **Not yet run live:** the implementing ticket must confirm it on a real runner and confirm that the pinned actionlint version knows these properties. The fallback is a `hub-ref` input that the caller sets to `v0`.
- The repo checkout comes first and the hub goes into `.factory-hub`, so the child's `git ls-files` never lists the hub. Pin `actions/setup-python` by SHA, as grill-bot does for every non-hub action.
- An alternative is to run `pre-commit` inside the workflow with a generated config pointing at the hub at `job.workflow_sha`. That gives filtering identical to the hook, but it adds more moving parts. The plain install is simpler as long as the script owns its suffix filter.

### Child: `.github/workflows/comment-check.yml` (thin caller)

```yaml
name: comment-check

on:
  pull_request:
  push:
    branches: [main]

permissions:
  contents: read

jobs:
  comment-check:
    uses: EduardBargues/software-factory-example-home-repo/.github/workflows/comment-check.yml@v0
```

No secrets are needed, so there is no `secrets: inherit` and no new zizmor `secrets-inherit` ignore. The caller's `contents: read` caps the called workflow, because permissions can only be kept or reduced down the chain. To use a non-default baseline, add `with: { baseline: path/to/baseline.json }`.

## How the baseline path flows

| Route | Where the path comes from | Default |
|---|---|---|
| pre-commit (local, local factory, agent commits) | manifest `args`, overridable by the child's hook `args` | `.comment-baseline.json` |
| CI reusable workflow | `inputs.baseline`, passed via `env` to `--baseline` | `.comment-baseline.json` |
| `/delete-comment` skill | writes/lowers the file at the same default path | `.comment-baseline.json` |

The script resolves the path against cwd, which is the child repo root in both routes (verified for pre-commit). Keys inside the baseline should be repo-relative POSIX paths, which is what both `git ls-files` and pre-commit pass.

## Fit with `checks/<stack>/` + `checks/common/`

- One root package `checks` holds the subpackages `checks.common`, `checks.python` and later `checks.terraform`. Every Shared check is one console script plus one hook id in the single `.pre-commit-hooks.yaml`. A child opts into each check by listing its id, so a Python child lists `check-comments` plus, say, `check-file-size`, and a Terraform child lists only what applies.
- The moved Python checks (open question in #43: `check_file_size.py`, `check_test_conventions.py`) slot in as `checks/python/*.py` with their own entry points. No new packaging is needed.
- The reusable workflows follow the same pattern: one `<check>.yml` per check, or later a single `shared-checks.yml` with a `checks` input, once there is more than one.

## Caveats

1. **`rev: v0` vs pre-commit caching.** pre-commit treats `rev` as immutable and caches the installed env by `(repo, rev)`. When `v0` moves, a developer machine (and the local factory, which reuses `~/.cache/pre-commit`) keeps running the **old** check until `pre-commit clean`. It also prints the mutable-ref warning on every run. CI is unaffected today, because grill-bot's `brakes` job does not cache `~/.cache/pre-commit`, but adding a cache keyed on the config hash would bring the problem back. Options for the map:
   - (a) keep `rev: v0` as decision 13 says, accept the warning, and have `/delete-comment` or the local runner run `pre-commit clean` / `gc` when the hub moves;
   - (b) pin pre-commit to a **point tag** (`rev: v0.6.0`) bumped by reviewed PR, the way `skills-lock.json` pins skills (ADR-0003 already makes that exception). This is reproducible and warning-free, and the CI workflow stays at `@v0`. The cost is that pre-commit and CI can run different check versions between bumps.

   I recommend **(b)**. Either way, record it in the ban ADR (decision 17).
2. **`pre-commit autoupdate` on `v0`** rewrites the rev to the newest tag on the hub's default branch, so a child running autoupdate silently converts `v0` into a point tag. That is one more reason to choose (b) deliberately.
3. **Package index access.** `language: python` needs a reachable public index for the build backend (and for any dependencies). Every child must set `PIP_CONFIG_FILE` (public PyPI) wherever hooks install: CI, the agent-implement warm-up step, and local `dev-setup`. `new-factory-repo.sh` must ship `.config/pip/pip.conf` to new repos. Do not point it at any token-gated index or embed index credentials in the config, and keep credentials out of Git.
4. **zizmor.** Hub-ref `uses:` at `@v0` already falls under grill-bot's `unpinned-uses` `ref-pin` policy for `EduardBargues/software-factory-example-home-repo/*`. Also:
   - pass `inputs.baseline` via `env`, never by `${{ }}` interpolation inside `run:` (template-injection);
   - keep `persist-credentials: false` on both checkouts (artipacked);
   - SHA-pin `actions/checkout` and `actions/setup-python` inside the hub workflow;
   - the home repo's own zizmor run (decision 15) needs no ignores for this file.
5. **Redundancy with `pre-commit run --all-files` in CI.** Grill-bot's `brakes` CI already runs every pre-commit hook, so once the hook is added there the check also runs in CI. The reusable workflow then duplicates it. It earns its place for children whose CI doesn't run pre-commit, and as a separate required status check. Decide whether grill-bot needs both or should `SKIP=check-comments` in `brakes`.
6. **Runtime budget (under 3s).** The first install builds a venv (several seconds, once per rev). Per-commit runs are fast (about 0.03s for the stub). Keeping the check stdlib-only keeps the install small.
7. **Supply chain.** The only build-time dependency is `setuptools`. Pin a floor and check advisories before choosing it. There are no runtime third-party dependencies. All AI-generated hook and workflow code needs human review before merge.

## Sources

- pre-commit docs, https://pre-commit.com/: "Creating new hooks", "Supported languages: python / unsupported_script", "Using the latest version for a repository", `try-repo`.
- GitHub Docs, "Reuse workflows" and "Contexts reference" (`job.workflow_repository`, `job.workflow_sha`, `job.workflow_ref`).
- Local experiment: `pre-commit try-repo` with a stub `checks/common/check_comments.py` (pre-commit 4.2.0); stubs removed afterwards.
