# Factory Runbook

How to **operate and debug** the factory pipeline in any child repo. To stand a new child up (labels, secrets, the Claude credential, the PAT), see [`NEW-REPO-CHECKLIST.md`](NEW-REPO-CHECKLIST.md). For the multi-repo design, see [`SPEC.md`](SPEC.md). A child's own docs cover only what is specific to it; `-terraform` keeps its own runbook.

> The factory is **built by hand**. The agent tasks must never edit `.github/`, `.pre-commit-config.yaml`, `.config/`, `CODING_STANDARDS.md` or a tool config file; in implement and review runs, the pre-commit hook refuses a commit that touches one of these paths, and the hub's `protected-paths` check looks again before pushing, because an agent can skip the hook. In the home repo, they also must not edit the paths every child trusts (listed with the home repo's review run, below the stage table). The hook of a person's own checkout has no such rule. So every change in this runbook is a hand-authored PR through branch protection.
>
> A **tool config file** is protected because it can override or weaken a brake:
>
> - at the root: `.coveragerc`, `.coveragerc.toml`, `.gitleaks.toml`, `.gitleaksignore`, `.importlinter`, `mypy.ini`, `pytest.ini`, `pytest.toml` (the last three also with a leading dot), `setup.cfg`, `tox.ini`, `zizmor.yml` and `zizmor.yaml`;
> - at any depth: `ruff.toml` and `shellcheckrc`, also with a leading dot, and `.gitattributes`, which can hide files from diff-cover and gitleaks;
> - below the root: `pyproject.toml`, because ruff reads the nearest one.
>
> The root `pyproject.toml` stays editable, because agents change dependencies there, but its **brake settings** don't: coverage, pytest, ruff, mypy, import-linter and vulture. Before pushing, implement and review runs compare those settings between the commit the agent started from and its last commit with the hub's `brake-settings` check, and refuse any difference except a higher coverage floor (`fail_under`).

---

## 1. The automated flow

```
ticket published (drafted)
        │  a HUMAN applies agent:explore
        ▼
  agent:explore ──► read-only verdict comment
        │  on VERDICT: easy-call, no protected path
        ▼
  agent:implement ──► builds, commits through the brakes, opens a DRAFT PR
        │  after the PR opens
        ▼
  agent:review ──► fixes what is safe, marks the PR READY, or labels it review:changes-required
        │
        ▼
     HUMAN MERGES
```

| Stage | Workflow | Task skill | Trigger | Hands off by |
|---|---|---|---|---|
| entry gate | — | — | human | applies `agent:explore` |
| explore | `agent-explore.yml` (a thin caller of the hub's `agent-explore.yml`) | `explore` | `issues: labeled` | adds `agent:implement` on `easy-call`, unless the change touches a protected path |
| implement | `agent-implement.yml` (a thin caller of the hub's `agent-implement.yml`) | `implement` | `issues: labeled` | moves the PR body's "## PRs" items into the ticket's **plan** comment (`<!-- factory:plan -->`, created on the first run, after its ticked items), then opens a draft PR that links to the plan, labelled `part-of-ticket:N` while the plan has later items, else `closes-ticket:N`, adds `agent:review` |
| review | `agent-review.yml` (a thin caller of the hub's `agent-review.yml`) | `review` | `pull_request: labeled` `agent:review`, or a push to a PR labelled `agent:review` that review didn't make itself (a draft PR opened mid-build without the label isn't reviewed on each push) | marks the PR ready, or labels it `review:changes-required` and keeps it draft; its `check` job posts the required check `review / verdict`, passing on the commit review left when the review verdict is `good-as-is` or `fixed`, failing when it is `changes-required` or the review failed, timed out or was cancelled |
| grade | `grade-tests.yml` (a thin caller of the hub's `grade-tests.yml`) | — (plain code) | every push to a PR, and every edit of its body | its required check `tests / gaps` fails while a **test gap** is unanswered, or when the PR is over the grading budget |
| mutation baseline | `mutation-baseline.yml` (a thin caller of the hub's `mutation-baseline.yml`; the hub's own is `mutation-baseline-caller.yml`) | — (plain code) | `pull_request: closed`, merged, from a branch of the repo | sets the **mutation baseline** of every file the PR's last grading scored whole, in `mutation-baseline.json` on the `mutation-baseline` branch (ADR-0027) |
| ticket links | `ticket-links.yml` (a thin caller of the hub's `ticket-links.yml`; the hub's own is `ticket-links-caller.yml`) | — (plain code) | a PR opens, is pushed to, or gains or loses a label | its `check` fails unless the PR carries `part-of-ticket:N` or `closes-ticket:N`, each naming an issue of the repo |
| merge | the `merge` job in the hub's `agent-review.yml` (skipped in the home repo) | — (plain code) | the review run published a verdict | squash-merges the PR at the commit review left when the verdict is `good-as-is` or `fixed`, its `closes-ticket:N` ticket's door is two-way or approved before the build, that ticket's latest explore report classed its blast radius `small`, it touches no protected path, its tests were graded and `brakes`, `tests / gaps` and `review / verdict` pass, waiting up to 30 minutes for those checks; otherwise leaves it for a human. Either way it comments its reason on the PR |
| close tickets | the `close` job in the hub's `ticket-links.yml` | — (plain code) | `pull_request: closed`, merged | closes every ticket a `closes-ticket:N` label names |
| close | the `close` job in the hub's `agent-retro.yml` | — (plain code) | `pull_request: closed` on an `agent/implement/` branch | on a ticket with a plan comment: ticks the merged PR's item there, naming the PR, and removes and adds `agent:implement` again while items remain, or comments that a closed middle PR waits for a human; the retro, score and record jobs run only at the ticket's last PR, and record also when close failed; the local factory does the same before its next implement run of the ticket, and removes `agent:implement` when it stops |
| retro | `agent-retro.yml` (a thin caller of the hub's `agent-retro.yml`), and the `retro` job in the hub's `agent-explore.yml` | `retro` | `pull_request: closed` on an `agent/implement/` branch, merged or not; or an explore verdict of `needs-a-human` or `blocked` (no PR: it stages the ticket and the explore report, and aims at ticket writing) | files the retro ticket, with a sub-issue for each proposal worth building |
| score | the `score` job in the hub's `agent-retro.yml` | — (plain code) | the PR merged | measures the merged code's coverage in a job that can only read the repo, for the `record` job |
| record | the `record` job in the hub's `agent-retro.yml` | — (plain code) | the retro and the scoring ended, even if they failed | writes the **ticket record** to `ticket-records.jsonl` on the child repo's `metrics` branch; it counts each earlier PR of the ticket's branch closed without merging as an implement **stop**; it finds failed runs by the `agent-<task>.yml` file name and the `<task> #<number>` job name, so keep both |

The home repo runs only the review stage, on its own PRs: `agent-review-caller.yml` calls the released `agent-review.yml` (`@v0`) when a PR opens, is pushed to, or is labelled `agent:review`; a PR from a fork gets none, so it can't merge. Its workflow, actions and task prompt are the released ones; everything in the checkout, skills included, is the PR's own. Its review run also can't commit to the paths every child trusts: `sandcastle/`, `checks/`, `scripts/`, `prompts/` and `.claude/skills/` (the `trusted_by_children` list in `.github/actions/protected-paths/check.sh`). A fix there is left for a human.

To run a stage by hand, run its task skill in a Claude Code session (`/explore <ticket>`, `/implement <ticket>`, `/review <branch or PR>`, `/retro <PR or ticket>`, or `/retro` alone for the current session) from the home repo, or from a child repo with the home repo added.

A human with the triage role or above always starts a ticket by applying `agent:explore` ([ADR-0020](../adr/0020-no-triage-labels.md)). From there an `easy-call` ticket advances to a reviewed PR on its own ([ADR-0017](../adr/0017-factory-merges-reviewed-two-way-doors.md)).

- Only `easy-call` advances. `needs-a-human` and `blocked` stop at the explore comment. `already-built` closes the ticket as completed, the report pointing to where the behaviour lives.
- An `easy-call` ticket whose report names a protected path (listed above) under **Where** doesn't advance either. The next-step comment names the path, and a human builds it.
- Explore and implement skip a ticket with open blockers and say so in a comment. Once they close, remove the stage's label and add it again. Implement fails when it can't read the blockers.
- A ticket labelled `sf:local` belongs to the **local factory**, so the cloud tasks skip it silently (see [`sandcastle/README.md`](../../sandcastle/README.md)).
- Labels accumulate as an **audit trail**; they are never removed, except `sample-me` (see the human sample below).
- When the `record` job fails, rerun it within 30 days, while the ticket's run artifacts exist. A rerun replaces the PR's record, scores included: writing it by hand with `ticket-record-cli.ts` blanks every score you don't pass ([ADR-0024](../adr/0024-ticket-records-measure-the-factory.md)).
- **The factory merges a PR that needs no human** ([ADR-0017](../adr/0017-factory-merges-reviewed-two-way-doors.md)). The **mutation score** blocks a merge only through `tests / gaps`, when a file the PR touches, one it changes or one its changed tests ran, scores below its **mutation baseline** with no reason ([ADR-0027](../adr/0027-a-pr-cant-lower-a-touched-files-mutation-score.md)). A `medium` or `large` blast radius, or an explore report with none, leaves the PR for a human. A one-way door counts as approved only when the latest explore report on the PR's `closes-ticket:N` ticket, posted by the factory (`github-actions[bot]`) or the repo's owner, a member or a collaborator, gave `easy-call` and the PR body's `**Door:**` line doesn't say "not approved". With no such ticket or no explore report, a human decides, so a `part-of-ticket:N` PR waits for a human. Home repo PRs stay a human's to merge.
- **The human sample: a human reads every tenth factory merge.** The merge step labels each PR it merges `factory-merged`, and every tenth one in a repo `sample-me` too, counting only `factory-merged` PRs, so neither human merges nor merges made before the step labelled them count. Read the PR, then remove `sample-me`; the label never blocks or reverts anything. A labelling failure leaves the merge as it is and only prints why.

---

## 2. Components

- **Workflows**: the stages above, plus `ci.yml` (the `brakes` job), `grade-tests.yml` (the `gaps` job), `mutation-baseline.yml` and `morning-rebase.yml`, in `.github/workflows/`.
- **`run-agent`**: the single swappable agent harness, pulled from the hub at `@v0` (`EduardBargues/software-factory-example-home-repo/.github/actions/run-agent@v0`). Every task invokes Claude through it, so changing the CLI or auth is a one-file change in the hub. Each task's model, tools and turn limit are in the hub's `sandcastle/claude-settings/settings.json`, which local runs read too. It runs the Claude Code CLI headless (`claude -p`) with `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`, so the agent's commands can't read the Claude credential. The scrub also runs the CLI in `default` permission mode: the settings' permission mode applies to local runs only ([ADR-0014](../adr/0014-subscription-token-claude-credential.md)).
- **Shared skills**: loaded at run time by the hub's `load-shared-skills@v0` action (ADR-0002).
- **Brakes**: the child's `pre-commit` hooks, which are its stack's linters, type checker, tests and security scanners plus the hub's **Shared checks**. The agents commit **through** the hook, and the PR's own `brakes` CI job re-runs them as the required status check.
- **Branch protection on `main`**: PR-only, `enforce_admins`, required checks `brakes`, `tests / gaps` and `review / verdict`. The repo setting `delete_branch_on_merge` is on, so a merged PR's branch is deleted.

---

## 3. Authentication & tokens

The token mechanisms worth knowing when debugging a run. Setting them up is in [`NEW-REPO-CHECKLIST.md`](NEW-REPO-CHECKLIST.md).

- **Claude auth (subscription token by default).** Each run uses the repo's **Claude credential** (ADR-0014), chosen by `CLAUDE_AUTH`. Unset or `oauth-token` uses the `CLAUDE_CODE_OAUTH_TOKEN` secret from `claude setup-token`; the `Resolve the Claude credential` step logs the choice and fails before the agent starts if the secret is missing. A run that hits the subscription's usage limit fails with the CLI's error; re-apply the label later.
- **Claude auth with federation (opt-in, `CLAUDE_AUTH=federation`).** No long-lived Claude key is stored. Per run, GitHub mints a short-lived OIDC token (audience `https://api.anthropic.com`). `run-agent` writes it to a file and the CLI exchanges it, through a WIF **federation rule**, for a short-lived Claude token. The rule must match the repo's **immutable** subject `repo:<owner>@<owner_id>/<repo>@<repo_id>:*`: numeric ids, not names, and the trailing `:*` covers both branch- and PR-triggered subjects. A mismatch shows `outcome: failure, reason: match_subject_prefix` in the Anthropic activity log. The four `ANTHROPIC_*` secrets are identifiers, not credentials: they are useless without the repo's OIDC token, and live in secrets only to keep the Anthropic org out of the public repo. The OIDC token expires about 5 minutes after it is minted, but a long run re-exchanges it later (`jwt_expired` was seen 14 minutes in), so `run-agent` re-mints it every 3 minutes and swaps the file in atomically.
- **FACTORY_PAT (cascade writes).** The built-in `GITHUB_TOKEN` can't trigger downstream workflows or make its PRs run CI. So the stage hand-offs (apply the next label, push, open the PR) use a fine-grained, single-repo PAT. The PAT owner is a collaborator, so the next stage's `Authorize the labeler` check passes. Write-mode checkouts use `persist-credentials: false`, so no token sits in `.git/config` for the agent to read; the PAT is injected only at the push and label steps. Implement and review never give it to the job that ran the agent: a `publish` job receives the agent's commits as a git bundle, checks them again and pushes. Mint or rotate it with the child's `scripts/mint-factory-pat.sh`.
- **Ticket text is data.** The agent tasks stage the issue title and body in `.factory/ticket.md` through environment variables, and pass agent output to later steps the same way. Neither is interpolated into a script or a prompt, and the prompt tells the agent to treat the file as data, not instructions.

---

## 4. Operating it

- **Start work**: open an issue, or apply `agent:explore` to an existing one.
- **Override a stage**: apply `agent:implement` or `agent:review` by hand to run that stage directly, e.g. after a `needs-a-human` verdict you judge safe.
- **Re-run a stage**: remove, then re-add its label. Re-adding a label that is already there fires no event. A cloud re-run of implement can't replace the commits of an earlier run: close its PR and delete the `agent/implement/issue-<n>` branch first.
- **Rebase a PR now**: add `agent:rebase` to the PR. The scheduled job rebases all open PRs each morning. A PR that conflicts is left as it is, with a comment.
- **Merge**: after review, the `merge` job merges the PR or comments why it didn't. You merge the PRs it leaves.

---

**See the ticket records:** open <https://eduardbargues.github.io/software-factory-example-home-repo/>, pick one child repo or all, and the last N tickets. The page reads each repo's `metrics` branch when opened, and GitHub may serve a copy up to 5 minutes old. `≥` marks a cost that misses a run. Its code is in [`site/`](../../site/), and a merge to `main` that changes it deploys it (`ticket-records-page.yml`). That needs **Settings → Pages → Source: GitHub Actions** once. To build it on your machine: `npm ci --prefix sandcastle`, then `npm --prefix site run build`, and serve `site/dist/`.

**Check a ticket record's coverage:** check out the merge commit in the child repo, run `uv sync --locked`, then `uvx --python .venv/bin/python --from git+https://github.com/EduardBargues/software-factory-example-home-repo@v0 test-scores`. The ticket record keeps no mutation score: each PR's is checked against the mutation baseline instead.

**Assess a repo's tests:** in an implement run or in the hub, `uv run mutation-run` gives the **mutation score** of the lines the branch changed, committed or not, and lists each surviving **mutant**. A factory review run, cloud or local, runs no mutation tool: it judges survivor reasons and directives by reading the code, and its report shows CI's `tests / grade` grading instead (#605, #678). So that the cloud review run finishes inside its job limit, its job also adds neither `mutation-run` nor `grading-budget` to a child repo. Lines the branch only moved, unedited but for whitespace, don't count as changed, here or in CI's coverage of the changed lines. Add `--touched-files` for the whole of every file the branch touched, before and after the change, with each surviving mutant marked new (on a changed line) or old; when the earlier score can't be measured, it says why and still gives the current one. Add `--all` for the whole repo, which can take minutes (over 15 for the hub). Add `--file <path>` for the whole of one file, whatever the branch changed; it lists only that file's surviving mutants. In the hub it also covers the TypeScript engine, through StrykerJS, once `npm ci --prefix sandcastle` has run: about 10 seconds plus the mutants in the changed files, twice with `--touched-files`, or 5 minutes for the whole engine. Engine code that tests only run in a child process shows as "no test runs this", even when they check it. In your own checkout of a child repo, run `uvx --python .venv/bin/python --from git+https://github.com/EduardBargues/software-factory-example-home-repo@v0 mutation-run`. It works on a copy, so your files stay as they are, and exits with 1 only when it cannot give a score ([ADR-0021](../adr/0021-mutation-score-measures-tests.md)).

**Catch old surviving mutants:** in the hub, `test-gaps.yml` runs daily, or by hand from the Actions tab. It grades the one file graded longest ago (files never graded first), records the date on the `test-gaps-graded` branch, and lets an agent add scenarios for the real gaps it finds. It opens a PR that changes only tests, with the file's **mutation score** before and after, and files a ticket for any bug a scenario exposes. When only noise is left it opens nothing, and while a `test-gaps/` PR is open it grades nothing.

**Unblock a PR with a test gap:** on every push, the hub's `grade-tests.yml` grades the lines the PR changed, and its `gaps` job keeps one comment on the PR that lists each **test gap**. Its check, `tests / gaps`, fails while a gap is unanswered. Close the gap with a test, or give its reason in the PR body, which reruns the check without grading again:

```markdown
**Left:**
- `src/bot/poll.py:42` only rewords a log message
- `src/bot/git.py:15`, `src/bot/git.py:20-31` equivalent values
```

Use the full path. A line starts with its locations, and a push that moves a gap to another line means updating its location. When the comment says the grading was skipped, the PR can merge, but nothing checked its tests: read the reason, and rerun the `grade` job if the failure was temporary. The review comment shows the grading as it was when the review ended, so "CI hasn't finished grading" there is normal, and a later grading doesn't update it: read the `gaps` comment instead. When the comment says the PR is too big to grade, it is over the grading budget (ADR-0026) and nothing was graded: split it into smaller PRs. The `grade` job's log prints the PR's **mutants** and the budget; `uv run grading-budget origin/main` prints the same before you push, in the hub or in an implement run; in your own checkout of a child repo, run `uvx --python .venv/bin/python --from git+https://github.com/EduardBargues/software-factory-example-home-repo@v0 grading-budget origin/main`. When the mutants can't be counted, the log warns and the PR is graded anyway. When `gaps` fails without naming a gap, GitHub couldn't be read: rerun it.

## 5. Debugging

**Where to look first:** the repo's **Actions** tab, in the failing workflow's run. `run-agent` streams the agent's steps live into a collapsed **agent steps** group: its reasoning text, each tool call (name and a short input) and whether it worked, with sub-agent steps indented and tokens redacted. Tool results are never printed, since the logs are public. On failure, it also prints the CLI's stderr and the final `result` event, redacted.

**After the logs:** each agent job's last step, **Keep the run** (for implement and review, the `publish` job's), uploads an artifact `run-<task>-<n>-<run id>-<attempt>` with `run-summary.json` and the full `transcript.jsonl` (tool results included), secrets redacted, kept for 30 days ([ADR-0015](../adr/0015-run-retention.md)). Download it from the run page or with `gh run download <run id>`. If the step says the run was not kept, it says why: a job detail or agent record was invalid or unsafe, the transcript held part of a private key, or a file could not be read or written.

**Reproduce an agent locally:** run the same `claude -p "<prompt>" --model … --permission-mode … --allowedTools … --disallowedTools … --max-turns …` the task uses (`sandcastle/claude-settings/settings.json` in the hub). For auth, set `CLAUDE_CODE_OAUTH_TOKEN` to a subscription token from `claude setup-token`. For a federation repo, set the four `ANTHROPIC_*` identifiers and point `ANTHROPIC_IDENTITY_TOKEN_FILE` at a token file instead. **Unset** `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` first: even empty, they shadow the chosen credential.

**Anthropic auth logs** (console) show denied exchanges with a reason. They are the fastest way to diagnose a WIF problem.

| Symptom | Cause | Fix |
|---|---|---|
| Auth log: `match_subject_prefix` denied | the WIF subject pattern doesn't match the OIDC `sub` | set it to `repo:<owner>@<owner_id>/<repo>@<repo_id>:*` (numeric ids, trailing `:*`) |
| `Claude Code is not installed on this repository` | the Claude GitHub App action was used | use the raw `claude -p` CLI through `run-agent` |
| `easy-call` verdict doesn't auto-advance | its next-step comment names a protected path; or the explore run could not apply `agent:implement` (its **Hand off the easy-call** step failed, usually an expired `FACTORY_PAT`), or it failed to set the verdict's labels; a comment under the report says so. Or the ticket already carried the label | for a protected path, build the ticket by hand; otherwise read the run's log, rotate `FACTORY_PAT` if it expired, then remove `agent:implement` if present and add it by hand |
| `pip` / `pip-audit` / pre-commit install 401 | a token-gated private index in the machine's pip config | `PIP_CONFIG_FILE` points at public PyPI (`.config/pip/pip.conf`) |
| a stage silently didn't run | `GITHUB_TOKEN` applied the label instead of `FACTORY_PAT` | apply triggering labels with `FACTORY_PAT` |
| implement fails with "touch the factory's protected paths", or review with "touch protected paths" | the agent's commits changed a protected path (listed at the top of this runbook) without the pre-commit hook refusing them, for example with `--no-verify`; nothing was pushed | make that change by hand in its own PR, then re-run the stage |
| implement or review fails with "change brake settings in `pyproject.toml`" | the agent's commits added, changed or removed the settings it names, or lowered the coverage floor; nothing was pushed | if the change is right, make it by hand in its own PR, then re-run the stage |
| implement or review fails with "the brake-settings check could not run" | the comparison itself failed, usually because `pyproject.toml` on the base commit is not valid TOML or `uv` failed; nothing was pushed | read the error in the run log, fix it, then re-run the stage |
| implement comments "Its review did not start" | the draft PR is open, but `agent:review` could not be added, usually because `FACTORY_PAT` expired | rotate the token if it expired, then add `agent:review` to the PR by hand |
| implement fails with "can't push the branch" on a re-run | the branch of the earlier run is still on GitHub, and the cloud never overwrites it | close its PR and delete the branch, then re-run the stage |
| a PR can't merge: `review / verdict` failed or is missing | its review required changes, failed, timed out or hit the Claude usage limit, or it carries `sf:local` and so gets no cloud review | fix what the review asked for and push, or add `agent:review` again to re-run it, removing it first if the PR has it (a PR opened by hand in a child gets its first review from the label); for `sf:local`, remove it and `agent:review`, then add `agent:review` again |
| a stage silently didn't run on a ticket | the ticket carries `sf:local` | the local factory owns it; remove `sf:local` to hand it to the cloud |

---

## 6. Improving the factory (the retro loop)

The factory improves by turning each miss into a durable guardrail. Don't just fix the one case: move the rule down to the cheapest brake so it can't recur.

**When to run it.** After a run gets something wrong that the brakes didn't catch, or after a human reviewer catches something the review run missed.

**Run `/retro`.** It is a human-invoked shared skill. Point it at the run's kept artifact, its Actions logs, or the merged PR. It audits the agent's environment and proposes improvements: navigation, automated checks, coding standards, steering files, tool economy, no-ops and information access.

**Not every finding is worth building.** `/retro` prices each finding (dollars, failed or redone turns, human time, never raw tokens) against what the change gives up, and lists the rest under "Not worth building". When you run it by hand, file tickets only from the first list, "Worth building".

**Route each finding to the cheapest layer:**

| Finding | Route |
|---|---|
| Mechanical (a fixed pattern, a banned API, an import shape) | A **check**: a lint rule, a test, or a custom script. *Prefer this.* A check every child needs becomes a hub **Shared check**. |
| Genuinely fuzzy (cross-file consistency, "matches the style") | A **coding standard**: a short line in `CODING_STANDARDS.md`. |
| A specific bug | A **regression guard**: a test, committed with the fix. |
| Process (about the workflow, not the diff) | The spec or the config, not `CODING_STANDARDS.md`. |
| A no-op or a duplicate | **Delete** it. |

**Separate the fix from the guardrail.** Fix the bug in the feature PR, and build the guardrail in its own PR.

**Roll out a new lint rule with the ratchet.** A new check often flags old code. Add the rule with a **lint baseline**, then let the **lint rule ratchet** fix one file per run until the baseline is empty.

**Who owns what.** The implementer writes a first draft. The review run enforces `CODING_STANDARDS.md`. `/retro` output, lint rules and hooks live in `.github/` and config, so a human builds them: the agents can't weaken their own brakes.

---

## 7. Known limitations

- **No factory-wide concurrency cap.** A single shared `concurrency` group is *not* used: GitHub keeps only one *pending* run per group and cancels earlier pending ones, which would silently **drop** queued factory work. Per-item groups dedupe same-issue and same-PR runs. A hard cost cap needs a runner limit or an external queue, not Actions concurrency.
- **The factory merges only after a review run.** A push to a PR labelled `agent:review`, the morning rebase's too but not review's own, starts one, so it can end in a factory merge. A PR it left that becomes mergeable without a push waits for a human, or for `agent:review` added again. In the home repo a human merges every PR, or hands a session that merge (ADR-0025 says which).
