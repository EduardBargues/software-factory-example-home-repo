# Standing up a new factory repo

A reusable, ordered checklist for adding a new child repo to this software-factory
setup. Steps **2** and **4** are the ones that silently bite first-timers — they're
provisioning steps, not code, so the factory looks correct but the first run fails.

Replace `<name>` with the new repo and `<owner>` with the GitHub owner throughout.

## What fills each service

| Service | Product |
|---|---|
| Ticket tracker | GitHub Issues |
| Ticket source | none yet: humans file every ticket |
| Git host | GitHub |
| Orchestrator | GitHub Actions |
| Runner | cloud: a GitHub Actions ephemeral VM; local: a process confined by macOS Seatbelt, started by the local factory engine (`sandcastle/`) |
| Observability platform | GitHub Actions run logs, each cloud run's redacted transcript and run summary (ADR-0015), the `/retro` task and the ticket records (ADR-0024) |
| Harness | Claude Code |

## Before you start: install the brakes on every clone

The **brake settings** (coverage, pytest, ruff, mypy, import-linter and vulture) are in `pyproject.toml`.

Once per machine, make every `git clone` and `git init` install the pre-commit hook, so no local commit skips the **brakes**:

```bash
pre-commit init-templatedir ~/.git-template
git config --global init.templateDir ~/.git-template
```

Worktrees share their clone's hooks. For a clone made before this, run `git init` in it once. A repo without a `.pre-commit-config.yaml` commits as before.

## 0. Scaffold the repo

Start from the hub's **stack template** for the repo's stack, never from another child repo. `scripts/new-factory-repo.sh <name> --stack python` copies [`templates/python/`](../../templates/python/), fills in the name, owner and description, seeds `.sandcastle/`, locks the dependencies and writes an empty `.comment-baseline.json` with `check-comments --init`. The result pins the hub's Shared checks at `rev: v0`, ships no comments and passes `pre-commit run --all-files`. `--local-only` stops before GitHub.

A template is copied once, at creation; the new repo owns its copy afterwards. Templates carry no comments, so each new repo starts with an empty Lint baseline.

Create it public and push (workflow files need the `workflow` token scope — `gh auth refresh -s workflow` first):

```bash
gh repo create <owner>/<name> --public --source=. --remote=origin --push
```

## 1. Branch protection and repo settings (match the other repos)

Require the `brakes`, `tests / gaps` and `review / verdict` (app: GitHub Actions) status checks (**strict**), PRs before merge, **enforce admins**,
no force-push, no deletions.

Delete a PR's branch when it merges:

```bash
gh api -X PATCH repos/<owner>/<name> -F delete_branch_on_merge=true
gh api repos/<owner>/<name> --jq .delete_branch_on_merge     # true
```

## 2. Factory labels — REQUIRED

Neither a human nor a run can apply a label that doesn't exist, so create them first:

```bash
for l in agent:explore agent:implement agent:review agent:rebase agent:grill-with-docs; do
  gh label create "$l" --repo <owner>/<name> --force
done
# plus any repo-specific labels, e.g. run-e2e for an IaC repo
```

`new-factory-repo.sh` creates these with the colours and descriptions the other child repos use.

For the owner axis (`sf:local`/`sf:github`), the explore `verdict:*` labels, `review:changes-required` and the merge step's `factory-merged` and `sample-me`, use the one shared
definition — idempotent, a second run is a no-op:

```bash
scripts/provision-local-factory-labels.sh <owner>/<name>     # --dry-run to preview
```

Delete GitHub's default `wontfix`: the factory rejects a ticket by closing it as "not planned"
([ADR-0020](../adr/0020-no-triage-labels.md)). `new-factory-repo.sh` does this too.

```bash
gh label delete wontfix --repo <owner>/<name> --yes
```

## 3. Secrets

`FACTORY_PAT` is the fine-grained, single-repo, expiring GitHub token the repo's tasks use to trigger downstream runs and open PRs, which the built-in `GITHUB_TOKEN` can't. One per repo.

```bash
gh secret set FACTORY_PAT               --repo <owner>/<name>   # fine-grained, THIS repo only: Actions/Contents/Issues/PRs/Workflows = R/W
```

Each repo ships a `scripts/mint-factory-pat.sh` wizard that automates this. The Claude credential's secrets are in section 4.

## 4. The Claude credential — REQUIRED

Pick the repo's **Claude credential** (ADR-0014): what every cloud agent run uses to reach Claude. The repo's `CLAUDE_AUTH` variable chooses it. Local runs use their own, a subscription token (the default) or an Anthropic API key, chosen at onboarding and stored alone in the developer's `.sandcastle/.env` ([`sandcastle/README.md`](../../sandcastle/README.md)).

- **Subscription token** (the default; your Claude plan pays; one owner's token, never shared): run `claude setup-token`, then store the token. `gh secret set` prompts for the value, so it stays out of your shell history. Setting `CLAUDE_AUTH` is optional: unset means `oauth-token`. Skip the federation setup below.

  ```bash
  gh secret set CLAUDE_CODE_OAUTH_TOKEN -R <owner>/<name>
  gh variable set CLAUDE_AUTH -R <owner>/<name> --body oauth-token   # optional
  ```

  The token expires after a year: regenerate it and run `gh secret set` again. A run that hits the plan's usage limit fails; re-apply the label later.

- **Federation** (opt-in; API billing, no stored secret): do the federation setup below, set the four `ANTHROPIC_*` secrets, then switch the repo over.

  ```bash
  gh secret set ANTHROPIC_FEDERATION_RULE_ID  --repo <owner>/<name>
  gh secret set ANTHROPIC_ORGANIZATION_ID     --repo <owner>/<name>
  gh secret set ANTHROPIC_SERVICE_ACCOUNT_ID  --repo <owner>/<name>
  gh secret set ANTHROPIC_WORKSPACE_ID        --repo <owner>/<name>
  gh variable set CLAUDE_AUTH -R <owner>/<name> --body federation
  ```

A run whose chosen credential has no secret fails before the agent starts and names the missing secret.

### Federation setup

**OIDC federation** is keyless auth: GitHub mints a short-lived OIDC token per run, exchanged for cloud or Anthropic access, so no long-lived secret is stored. The agent authenticates via GitHub OIDC → Anthropic Workload Identity Federation.
The federation rule's **subject prefix must match the new repo's OIDC subject**, which
is the immutable form:

```
repo:<owner>@<owner_id>/<name>@<repo_id>:…
```

Get the numeric ids:

```bash
gh api repos/<owner>/<name> --jq '{owner_id: .owner.id, repo_id: .id}'
```

Then **either** broaden an existing rule's subject prefix to cover the repo, **or** add a
dedicated rule (subject prefix `repo:<owner>@<owner_id>/<name>@<repo_id>`) and point the
repo's `ANTHROPIC_FEDERATION_RULE_ID` secret at it.

**Verify** in the Anthropic Console's federated-authentication activity log: a run should
show `outcome: success`. A prefix mismatch shows `outcome: failure, reason: match_subject_prefix`
(and the CLI retries for ~3 min before the task fails — so it looks like a mid-run error).

## 5. AWS OIDC (only if the repo deploys)

Parked with the Terraform child ([ADR-0013](../adr/0013-terraform-child-parked.md)): no hub-managed AWS roles exist, so wire AWS OIDC by hand.

## 6. Wire it into the hub

Add a one-line pointer to the new repo in this home repo's [`CLAUDE.md`](../../CLAUDE.md),
and add it to [`GLOSSARY-MAP.md`](../../GLOSSARY-MAP.md) if it has its own vocabulary.

Add it to [`site/child-repos.ts`](../../site/child-repos.ts), so the ticket records page shows it. The page only reads public repos.

The repo gets the hub's **grading budget** (135 engine or 135 Python mutants). If its tests grade much faster or slower, time a graded run and add its own numbers to `BUDGETS` in [`checks/python/grading_budget/grading_budget.py`](../../checks/python/grading_budget/grading_budget.py).

## 7. Smoke test

Open one trivial issue ("add a line to the README") and confirm it auto-chains
**explore → implement → review** to a review-ready PR. Green both ways = the repo is live.
Then close the throwaway issue/PR.
