# `sandcastle/` — hub-owned local factory engine

The **single source of truth** for the local factory. It runs a factory **task**
(**explore** — read-only — plus **implement** and **review** — write-back) on a developer's machine via
[`@ai-hero/sandcastle`](https://github.com/mattpocock/sandcastle)'s native macOS **Seatbelt**
sandbox — **coexisting** with the cloud runner, not replacing it. Piloted on grill-bot
(wayfinder [#49](https://github.com/EduardBargues/software-factory-example-grill-bot/issues/49)),
generalised here by [#28](https://github.com/EduardBargues/software-factory-example-home-repo/issues/28)
(decision: grill-bot [T2 #54](https://github.com/EduardBargues/software-factory-example-grill-bot/issues/54)).

## Pull-at-ref — the local analogue of `load-shared-skills`

The engine **and the onboarding** live **once, here**. Each child repo carries only a ~30-line
bash **seed** (`.sandcastle/start.sh`) plus per-repo config; the seed does the irreducible
preflight (macOS, `git`, Node — you can't check "is Node installed?" from inside Node), then
*pulls* this engine at run time — the local mirror of how a child's CI pulls shared skills and
shared workflows at the moving tag `v0` (ADR-0002, ADR-0003). A fix here — engine **or
onboarding** — lands **once** and every child inherits it. ADR-0010 dissolved the old
`sandcastle.mjs`: its pull logic folded into the bash seed, its delegation into the engine
entrypoint (`onboard.ts`).

```
child repo                      the seed pulls …          shared per-ref cache
.sandcastle/start.sh      ──  git fetch hub @v0  ──▶  ~/.factory/sandcastle/v0/
.sandcastle/.env  (per-dev)                            ├ sandcastle/  (this dir)
                                                       │  ├ onboard.ts      entrypoint: set up, then start the task
                                                       │  ├ local-setup/    gh, the Claude credential, npm ci once
                                                       │  ├ local.ts        a whole use case: explore, implement or retro (dry run; --post publishes)
                                                       │  ├ run-review.ts   the same for review
                                                       │  └ poll.ts         the unified orchestrator loop
                                                       └ prompts/python/{explore,implement,review,retro}.prompt.md   hub-owned, pulled (not copied)
```

The **task prompts are pulled too**, not carried per-repo (ADR-0007 / ADR-0010, home-repo #37):
they live once in the hub at `prompts/<stack>/<task>.prompt.md` (`stack` **hardcoded to `python`**
for now) and ride the same `@v0` pull as the engine, which reads them from the cache relative to
its own dir. A child repo therefore carries no prompt files. The stack-specific toolchain + brake
instructions (e.g. `uv sync`, commit-through-hooks) live **in the per-stack prompt**, which is what
keeps the engines stack-agnostic. A task's procedure lives in its **task skill** in the hub's
`.claude/skills/` (`explore`, `implement`, `review`), and the task prompt is only its runner adapter; the engine
mounts the hub clone read-only and adds it with `--add-dir`, so the agent loads the skill. Reading `stack` from `factory-lock.json` and adding
`prompts/terraform/…` stays [T4 #52](https://github.com/EduardBargues/software-factory-example-grill-bot/issues/52).

- **Pinned at a moving tag `@v0`**, never raw `main` and never a SHA lockfile (grill-bot T2
  decision 2). `@v0` gives *auto-latest with no child-side bump* while keeping a **release
  boundary**, **reproducibility**, and a **safe `npm ci`**: npm lifecycle scripts run
  **un-sandboxed on the host**, so the dependency tree must come from a **reviewed, tagged
  ref**. The pin is a `HUB_REF` constant in the seed — there is **no new lockfile** to bump.
- **Per-ref cache** at `~/.factory/sandcastle/<ref>/`: cloned + `npm ci`'d **once**
  (`local-setup/`, guarded by a lockfile-hash stamp), then reused across repos and across
  poller ticks. Different refs never clash. The stamp lives inside `node_modules/` (untracked,
  wiped with it), so it can't drift from the installed tree and survives the seed's
  `git reset --hard`.

## How a child invokes it

**The easy path for a developer** — one command, zero prior knowledge, from the child repo:

```bash
./.sandcastle/start.sh        # preflight → pull the engine → onboard → start the poller
```

`start.sh` **is** the seed (ADR-0010): it does the irreducible bash preflight (macOS, `git`,
Node ≥ 24), pulls the engine at `@v0` into the per-ref cache, and `exec`s the pulled
entrypoint `onboard.ts`. The entrypoint does the **onboarding** — `gh` present + authenticated,
the one-time **Claude credential** (it asks: a subscription token from `claude setup-token`, the
default, or an Anthropic API key; only the chosen one is written to `.sandcastle/.env` `chmod 600`),
and `npm ci` once per lockfile — then prints the "apply these labels" hint and starts the task. Idempotent — safe to re-run.
`--setup` re-asks the credential and stops there, so it takes nothing else. An unknown task is refused before setup.
`onboard.ts` exits with 1 when setup failed, 2 when it was refused, otherwise with the task's own code.
`--once` / `--interval` / `--repo` pass through to `poll`.
`poll --repo` must name the checkout's own repo: a review of any other repo's PR is refused.

The seed reads two env vars of its own. Override them only to test a hub ref before it is released to `@v0`:

| env | meaning | default |
|-----|---------|---------|
| `FACTORY_HUB_REPO` | the hub clone URL the seed pulls the engine from | the hub's GitHub URL |
| `FACTORY_HUB_REF` | the hub ref the seed pulls (re-fetched every run, so a moved tag is picked up) | `v0` |

The seed sets two env vars the engine reads, so the engine is repo-agnostic:

| env | meaning | default |
|-----|---------|---------|
| `SANDCASTLE_TARGET_REPO` | the repo to run the task on (git root) | `cwd` |
| `SANDCASTLE_CONFIG_DIR`  | the child's `.sandcastle/` — holds the per-dev `.env` | `<target>/.sandcastle` |
| `SANDCASTLE_PROMPT`      | explicit prompt-file override, **test-only** — the prompt is normally pulled from the hub (above) | *(the pulled `prompts/python/explore.prompt.md`)* |
| `SANDCASTLE_<TASK>_MODEL` | override the agent model **per task** (`SANDCASTLE_EXPLORE_MODEL`, `SANDCASTLE_IMPLEMENT_MODEL`, `SANDCASTLE_REVIEW_MODEL`, `SANDCASTLE_RETRO_MODEL`) | the task's local model in [`claude-settings/settings.json`](claude-settings/settings.json) |
| `SANDCASTLE_<TASK>_MAX_TURNS` | cap the agent's loop for implement, review or retro (one turn = one model step + its tool round); hitting it force-stops the agent mid-feature, so implement's default is generous because it edits, runs the brakes, fixes what they flag, commits and writes the PR body. The run is also bounded by sandcastle's 10-minute idle timeout (cloud bounds it by a 30-minute wall-clock), and the cap can be swept without a code edit | the task's `max_turns` in the same file |

After onboarding, `onboard.ts` starts the task's runner. A developer never calls it directly — the
seed does; it maps a task to its engine:

```bash
# via the seed:  ./.sandcastle/start.sh <task> [args]   (onboard.ts → runner)
explore   <issue-number> [--post] [--repo owner/name]    # → local.ts explore
implement <issue-number> [--post] [--repo owner/name]    # → local.ts implement
review    <pr-number>    [--post] [--repo owner/name]    # → run-review.ts
retro     <pr-number>    [--post] [--repo owner/name]    # → local.ts retro
poll      [--interval 60] [--once] [--dry-run] [--repo owner/name]   # → poll.ts   (the default task)
```

- **`explore`** → `local.ts explore`, which only wires `runExplore` (`use-cases/explore/`, reached through
  `interface.ts`) to the real GitHub, sandbox and terminal. Default is a **dry run** (prints the report, posts
  nothing) so a human reviews the AI verdict first. A ticket that doesn't exist, is closed, has open blockers or is
  really a PR is **refused** before the agent runs. `--post` comments the report with the ticket's next step, and applies
  the owner/provenance label `sf:local` plus the matching `verdict:*` label (swap-don't-stack).
  On `easy-call`, unless the report's `where` names a protected path, `--post` then applies
  `agent:implement`, so the poller goes on to implement
  (ADR-0017); the cloud implementer skips the ticket because it carries `sf:local`.
  If that last label fails, the run exits non-zero and the poller won't explore the ticket again: add
  `agent:implement` by hand. The agent returns **structured data**: explore passes the
  report's JSON Schema to Claude Code's `--json-schema`, so the CLI corrects a wrong shape
  in-session and stdout is the report JSON. The schema is defined once, in Zod, in
  `use-cases/explore/report.ts`; the engine re-checks the answer against it (required fields, enums, length caps,
  repo-relative paths), then its cross-field rules, then a leak pass (no host paths or HTML), and
  **renders the comment itself** from one fixed template (Request → Where → Blast radius → Door →
  Size → Readiness → Risks → one `VERDICT:` line). An **invalid report
  posts nothing and applies no label** (fail closed); the errors are logged — retry with `explore <n> --post` or by restarting the loop.
  Exit codes: 0 explored, 1 failed, 2 refused.
- Every runner and the poller reach GitHub through `adapters/github/`, which makes a bounded retry (2s/5s/10s) on
  transient network failures. Creates (issues, comments, PRs) retry **only** when the request
  never reached GitHub (DNS/connect/TLS handshake), so a retry can never post twice.
- **`implement`** → `local.ts implement`, which only wires `runImplement` (`use-cases/implement/`, reached through
  `interface.ts`) to the real GitHub, sandbox and terminal. Builds a ticket in **write mode** and opens a **draft PR**,
  split across the Seatbelt boundary at the line of code execution (**ADR-0008**): the agent
  **edits + commits through the pre-commit brakes _inside_ the sandbox** (contained, parity with
  cloud's VM); then **deterministic host-side steps** (no agent code) push the per-issue feature
  branch `sandcastle-implement/issue-N`, open a draft PR on `main` or reuse the branch's open one, and stamp `sf:local` + `agent:review` **on the PR**. Push/PR use the
  **developer's own `gh` auth** (not `FACTORY_PAT`); the commit **author** is the `software-factory`
  bot. Default is a **dry run** (agent runs + commits to a local branch, but pushes nothing / opens
  no PR / applies no labels — prints the plan); `--post` performs the write-back. It stops at a
  **draft PR** — never auto-ready, never auto-merge (the two human gates stay intact). The
  `sf:local` label on the PR is what makes the cloud `agent-review` gate skip it (T11 #66). A local review posts no
  `review / verdict`, the check main requires, so to merge the PR remove `sf:local` and `agent:review`, then add `agent:review` again (ADR-0025); the cloud merge step may then merge it, so relabelling gives up the local human merge gate. The work starts at the latest `main` of
  `origin`, whatever the checkout is on. A ticket that doesn't exist, is closed, has open blockers, is really a PR or
  belongs to another repo than the checkout's is **refused** before the agent runs. On a ticket with a plan (a
  `<!-- factory:plan -->` comment holding its "## PRs" checklist), the branch's last closed PR is handled first, as the cloud's `close` step does: a merged one ticks its
  item, naming the PR, and a middle one closed without merging is **refused** once, with a comment and `agent:implement`
  removed until a human adds it again. A post moves the agent's "## PRs" items and views out of the PR body into the plan, after its
  ticked items, before the PR links to it and carries its ticket label, `part-of-ticket:<N>` or `closes-ticket:<N>`. Uncommitted changes, no commits, or
  a changed protected path or brake setting fail the run, and nothing is pushed. Before its agent starts, implement
  prepares its own sandbox, and review its own copy of the same (ADR-0012): the caches sandboxes share under
  `~/.factory`, a pre-commit cache keyed by the commit the hub's `v0` points at (one unused for more than 24 hours is
  deleted), the hub clone mounted read-only and the command that installs the brakes. A hub with no `v0`, or one that
  can't be reached, fails the run before the agent starts. Explore and retro only mount the hub clone read-only.
  Exit codes: 0 implemented, 1 failed, 2 refused.
- **`review`** → `run-review.ts`, which only wires `runReview` (`use-cases/review/`, reached through `interface.ts`) to
  the real GitHub, sandbox and terminal. Reviews an **existing PR** (argument is a **PR number**, not an
  issue): the host points a local branch at the PR's **own head branch**, for an isolated worktree, and stages the
  PR **diff** against the PR's own base branch, the originating **spec** and the **base** as files (`.factory/diff.patch`,
  `.factory/spec.md` (every ticket its `closes-ticket:<N>` and `part-of-ticket:<N>` labels name; one whose author GitHub doesn't count as an
  owner, member or collaborator is named without its text), `.factory/base.sha` and the PR's body,
  `.factory/pr-body.md`), so the
  sandbox reads them with **no network**. A PR that is closed, from a fork or of another repo than the checkout's is
  **refused**, and a ticket that can't be read stops the review. The agent runs the hub's `review` task skill, which finds problems with `code-review`
  (the hub clone is mounted read-only and added with `--add-dir`, so Claude Code discovers its skills),
  then **commits fixes through the brakes _inside_ the sandbox** (same write mode / toolchain /
  hook as implement); then **deterministic host-side steps** push fixes **only if any were made**, never by force,
  post the review comment, and mark the PR **ready**
  (draft→ready) unless the report's verdict is `changes-required`, which labels it `review:changes-required` and keeps it draft. Dev's own `gh` auth; `software-factory` commit author. Default is a **dry run**
  (agent runs + commits fixes to the local branch, but pushes nothing / posts nothing / leaves the PR
  as-is, and prints the review); `--post` performs the write-back. It stops at a **ready PR**, never
  auto-merge (the human merge gate stays intact). Like explore, the agent returns **structured data**
  through `--json-schema`; the schema is defined once, in Zod, in `use-cases/review/report.ts`. The engine
  re-checks the answer against it (shape, then the **consistency** rules: any `blocking`, `security` or `impact` finding or
  unmet spec criterion ⇒ `changes-required`; a finding listed in both `fixed` and `left` fails), then
  checks the listed `fixed` against the branch, then the leak pass, then
  renders the PR comment from one fixed template (Fixed → Left for a human → Spec ✅/❌ → Test grading → Verdict). The test grading is CI's, for the
  commit under review: the engine reads it after the agent finishes, and a missing, unfinished or
  unreadable one shows as skipped, with the reason. Validation runs **before any write**: an invalid
  report, uncommitted changes, a protected path or brake setting changed, or a PR that got new commits meanwhile
  publishes nothing (fail closed). A failed `--post` leaves a note on the PR, which also says what was already published when GitHub fails part-way.
  Exit codes: 0 reviewed, 1 failed, 2 refused.
- **Run summary** → `run-summary.ts` in each of explore, implement, review and retro, which each keep their own copy. Every explore, implement, review and retro run, dry or `--post`,
  writes one JSON summary to `.sandcastle/logs/run-<task>-<n>-<started>.json` when it exits: task,
  repo, ticket or PR, model, start time, duration, outcome (`verdict`, `committed`, `pr-opened`,
  `review-ready`, `review-blocked` or `failure`) with its detail, whether it posted, and the token
  figures summed from the session transcript (and cost when the transcript reports it). A run that
  exits non-zero, or dies before it ends, records `failure`. A retro whose filing stops part-way records
  `failure` too, but says it posted and links the retro ticket. The session transcript goes beside it as
  `run-<task>-<n>-<started>.jsonl`, trimmed and redacted by the use case's own `transcript.ts`. A
  transcript that holds part of a private key is not written, and the run says so. Cloud runs write the same schema
  (`runner: "cloud"`) through `keepRun` in `interface.ts` (`run-retention-cli.ts` calls it), used by the hub's
  `.github/actions/keep-run@v0`: it redacts secrets from the summary and the transcript `run-agent`
  recorded, and uploads both as an artifact for 30 days (ADR-0015). Implement and review publish in a later job, so their
  agent's job sends the redacted run there (`hand-off: send`) and that job keeps it with its outcome (`hand-off: receive`).
- **Sweep report** → `use-cases/sweep-report/` (+ `sweep-report-cli.ts`) — not a local task: the cloud
  **Lint rule ratchet** uses it through the hub's `.github/actions/sweep-report@v0`. The same
  pattern: one Zod schema → the JSON Schema `run-agent` passes to `--json-schema` → re-check
  (no overlapping comments) → checks against the branch (every comment in the swept file, the comments
  cover the base baseline's count, every ADR named is there) → leak pass (verbatim fields are exempt;
  they render as code) → the PR body, with the lines shed counted by git. Without a rendered body,
  nothing is pushed and no PR opens.
- **`poll`** → `poll.ts` — the **unified local orchestrator loop** (grill-bot T7 #56 → #70;
  supersedes the explore-only `poll-explore.mjs`). `poll.ts` only wires `runPoller`
  (`use-cases/poll/`, reached through `interface.ts`). Outbound GitHub poll (no inbound exposure; not a
  webhook / self-hosted runner), foreground, Ctrl-C to stop. Each tick builds **one priority-ordered
  candidate list** across the three stages and runs **one unit of work**, re-polling immediately
  while work remains (drain) and sleeping `--interval` (60s) only when idle:

  | priority | stage | candidate | dedup marker | runs |
  |---|---|---|---|---|
  | 1 | review | open **draft** PR, `sf:local` + `agent:review` | draft→ready (`gh pr ready`) | `run-review.ts <pr> --post` |
  | 2 | implement | open issue, `sf:local` + `agent:implement`, **no open PR** on `sandcastle-implement/issue-N` | the PR's existence | `local.ts implement <n> --post` |
  | 3 | explore | open issue, `sf:local` + `agent:explore`, no `verdict:*` | the `verdict:*` label | `local.ts explore <n> --post` |

  Oldest first within a stage. An **in-memory attempted-set** is a second guard, so a failed or
  unparseable run can't re-fire every tick (restart to retry). Explore/implement issues with open
  dependency blockers (ADR-0004) are **skipped**, saying so, and self-heal once blockers close; review
  PRs have no blocker pre-check. When GitHub can't be read, blockers included, the tick **starts nothing**, prints
  the error and tries again after the interval. Every tick prints a **heartbeat**
  (`[poll 14:03:07] 0 PRs to review · 0 to implement · 0 to explore`) so idle ≠ silent.
  **Authority boundary (ADR-0008):** the loop itself applies **no labels** and **never merges**. Two
  hops advance on their own: explore→implement (the explore runner stamps `agent:implement` on an
  `easy-call` ticket that touches no protected path) and implement→review (the implement runner stamps `agent:review` on its draft
  PR). The human gates are **entry** (you apply `sf:local` + `agent:explore`) and **merge**. `--once` = one tick (at most one unit), failing when
  that unit fails; `--dry-run` queries and prints the ordered plan plus the unit it **would** run, then ends, never
  starting a runner (read-only — safe against a live repo). Without `--repo` it watches the repo of the
  checkout's `origin`. A bad
  argument, an unknown repo, or not exactly one Claude credential is **refused**. Exit codes: 0 finished, 1 failed, 2 refused.

## End-to-end QA

[`scripts/e2e-local-factory.sh <workdir>`](../scripts/e2e-local-factory.sh) walks one fresh
ticket through the real loop: no labels → explore → implement → review → ready PR,
asserting each stage against GitHub state. It creates the ticket from a template in
[`scripts/e2e-tickets/`](../scripts/e2e-tickets/) (the file name is the child repo), clones into
`<workdir>`, and cleans up **only** what it created: closes its PR, deletes its ticket and clone.
It is manual and gates no **release** (ADR-0019): run it after merging an engine change, once the
hub's CI has moved `v0`.

## Auth — a token in the environment, not your Keychain

The Seatbelt sandbox gets a fresh `$HOME` and **cannot reach the host macOS Keychain**, so an
interactive `claude` subscription login does **not** carry into the sandbox. Provide a token
via the environment instead (sandcastle's documented path). Onboarding asks which **Claude
credential** to use and stores exactly one in the child's `.sandcastle/.env` (gitignored; `chmod 600`):

- **`CLAUDE_CODE_OAUTH_TOKEN`** — uses your Claude **subscription**; generate with `claude setup-token`. The default.
- **`ANTHROPIC_API_KEY`** — API billing.

To switch, run `./.sandcastle/start.sh --setup` and pick the other one; the old one is removed.
The credential in `.sandcastle/.env` wins: onboarding drops the other one from the run's
environment, so a key exported in your shell can't silently shadow it. With no credential in
`.sandcastle/.env`, one exported in your shell is used as is. Two in the same place are refused.
Source it from your secret manager — **never hardcode or commit it**. Credentials are
**per-dev**; they are never shared or pulled from the hub.

## One app, its use cases and scenarios

The engine is one **deep module** (ADR-0023): one app whose **use cases** are independent of each other. The aim
is that coding and testing are as simple as possible. New code follows these rules, and each use case follows
them as it migrates:

- **Tests, composition roots and code outside the engine enter only through `interface.ts`.** It holds no logic beyond
  handing over to the files behind it.
- **The interface offers one operation per use case**, for local runs, and one per **step** the cloud calls. Each is
  something a caller would name (stage, post), never a helper exposed for a test.
- **Local setup is the exception to one interface.** It installs the packages that `interface.ts` loads, so `onboard.ts`
  enters it through `local-setup/interface.ts`. The engine's interface offers it too, for the tests. Nothing in
  `local-setup/` may import a package, or a file outside its folder.
- **Operations take typed requests**, never raw arguments (`argv`, unparsed text, loose strings).
  One exception: `runPoller` takes the command line and refuses a bad one itself (#310 "Poll is tested through its interface").
- **Parsing is its own operation, and it can refuse.** An input that makes no sense is refused there,
  never passed on.
- **Dependency types are exported, and name only what the operation uses.**
- **Scenarios come from the interface**: a value that makes no sense is a typing problem, not one more scenario.
- **A composition root** (a runner script, a CLI) only wires real dependencies into the interface.
- **Use cases never import each other.** Everything only one needs lives in its folder. When some need the same
  code, each has its own copy.
- **`common/` holds only what every use case needs**, configuration included.
- **A use case never talks to a technology directly.** It calls an **adapter**, one per technology and shared by the
  use cases, which takes and returns typed values, makes no decisions and never calls another adapter.
- **`adapters/github/` reads its token again for each request**: `GH_TOKEN` when set, otherwise `gh auth token`.

`check-engine-interfaces` enforces what a check can read in the imports and the interface files. It fails when:

- a composition root, a test or any other file outside `use-cases/`, `adapters/` and `common/` imports from them
  directly, instead of from `interface.ts`;
- a use case imports another one, an adapter imports a use case or another adapter, or `common/` imports a use
  case. Importing the engine's own `interface.ts` from any of them counts, because it leads to every use case;
- code outside `claude-settings/`, `local-setup/` or `task-skills/`, or a test or DSL inside one, imports past that folder's own
  `interface.ts`;
- anything but test code imports from `tests/fakes/`;
- an `interface.ts` holds anything but imports and re-exports (types included), or has no code behind it.

Review enforces the other rules above.

Every piece of engine code lives in the use case that needs it. What several need, such as the run summary, the
transcript's redaction, the leak pass and the protected paths, is copied into each, and a fix to one copy has to be
made in the others. Nothing yet is needed by every use case, so `common/` doesn't exist yet; the tree below shows where it goes. `local.ts` and `cloud.ts` run explore,
implement and retro: each other task still has its own `run-*.ts` and `*-cli.ts`, and `claude-settings/` and
`task-skills/` still have their own interface, DSL and tests:

```
interface.ts                all that code outside the engine may import
onboard.ts                  what a child's start.sh calls: setup, install, then local.ts
local-setup/                what onboard.ts needs before any package is installed, with its own interface.ts
local.ts                    runs a whole use case: local.ts retro 9 --post
cloud.ts                    runs one step, for GitHub Actions: cloud.ts retro stage 9 …
use-cases/
└ retro/
  ├ retro.ts                the use case: chains the steps
  ├ cloud.ts                runs the one step the cloud names
  ├ step-files.ts           reads the files the cloud hands to a step
  ├ request.ts              reads a developer's arguments
  ├ step-request.ts         reads the cloud's arguments for one step
  ├ local-setup.ts          a local run's settings and Claude credential
  ├ proposals.ts            how proposals and missing runs read
  ├ stage.ts, file.ts       the steps, one file each
  ├ close.ts, prs-checklist.ts  the close step: ticks a merged PR's item in its ticket's plan
  ├ runs.ts                 which runs belong to the cycle, and which are missing
  ├ cycle-files.ts          how the staged PR and list of runs read
  ├ ticket-file.ts          how the staged ticket and its explore report read
  ├ tickets.ts              how the retro ticket and its sub-issues read
  └ report.ts               the step that checks the report, and rules that touch no technology
adapters/
└ github/                   one file or folder per technology (GitHub through Octokit)
common/                     only what every use case needs
tests/
├ retro/
│ ├ dsl.ts                  optional helpers, in older tests (or several: <part>-dsl.ts)
│ └ <scenarios>.test.ts     one or more files, named for what they cover
└ fakes/
  └ github.ts               one fake per technology, imported only by tests
```

Every engine test is a **scenario**: it drives the engine through its interface and checks what went outside or what
was stored. Beyond that, write it however you like: any name, plain `node:assert`, helpers or none. Fake only the
technologies the engine uses (GitHub's API, `gh`, the `claude` CLI, `git`, the SDK), never our own code. A fake
answers from what it is asked, and fails on a request it doesn't know. Nothing behind the interface has tests of its
own, adapters included: the scenarios cover it. A composition root has none either, with one exception: a scenario of
local setup starts `onboard.ts --help` without any installed package, because every child repo's first start does.
`tests/fakes/programs.ts` fakes the programs that local setup only starts and whose exit code is all it reads.

`check-engine-test-conventions` checks every engine test file:

- it lives in its use case's folder, `tests/<use case>/`, and is named `*.test.ts`, so Node runs it;
- it imports only Node's own modules, the fakes, its use case's DSL and the engine's `interface.ts`, which must exist.

Older tests are written in given/when/then, with helpers in a `dsl.ts` (or `<part>-dsl.ts`). They stay as they are. A
DSL exports `outcome`, never `then`: oxlint rejects a module that exports `then` (`unicorn/no-thenable`), because
`await import()` would treat it as a promise.

Until they migrate, `claude-settings/` and `task-skills/` keep their tests in their own `tests/` folder, which
import their own DSL and `interface.ts` instead. The check names those two; no other folder may do the same.

Each use case that keeps local paths out of what it publishes, redacts secrets or checks protected paths has a
scenario for it. The protected-paths scenarios of explore and retro read the lists in
`.github/actions/protected-paths/check.sh`, so their copies can't drift from the check that guards them.

## TypeScript, run by Node directly

The engine is TypeScript that Node ≥ 24 runs through its built-in type stripping, with no build
step. So the code uses only erasable syntax (no `enum`, `namespace` or parameter properties),
and relative imports name the `.ts` file. Strict `tsc` (`tsconfig.json`, no emit)
runs on every hub commit and in the hub's CI. The engine tests don't run on commit: they run in CI
and in the full run before you finish (see the hub's [`CLAUDE.md`](../CLAUDE.md)). TypeScript,
`@types/node` and StrykerJS (the engine's half of `uv run mutation-run`) are dev dependencies:
local setup installs with `npm ci --omit=dev`, so no run ships them. Run `npm ci` in
`sandcastle/` before any hub commit, because the hooks need `tsc`. The full run needs it too: the
hub's Python tests run StrykerJS. The `overrides` in `package.json` move StrykerJS's
`glob` and `minimatch` to versions without known vulnerabilities; drop them once StrykerJS depends on fixed ones.

The engine tests also measure line coverage, and `check-engine-coverage` follows the same rule as
Python: line coverage below the fixed `floor` in `coverage-floor.json` fails, and so does a
change that leaves more than 10% of its engine lines uncovered. Deleting covered code with its
tests passes while coverage stays above the floor. The floor can't be lowered: a branch whose floor
is below its merge base's fails. Each check uses up `coverage.lcov`, so run the tests again before
checking by hand.
Files no test loads count as uncovered; test files, `tests/` folders (fakes included) and DSL files
(`dsl.ts`, `*-dsl.ts`) don't count at all. When an entry point becomes a **composition root**, add
its path to `composition_roots` there to leave it out; one that still holds logic stays counted.

Oxlint lints the engine with its default rules, and any warning fails the hook. Biome only
formats it (`biome.json` at the hub root: spaces, line width 100, Biome's linter off). Both run as
hub pre-commit hooks and in CI. Their `language: node` hooks need a recent npm: npm 11.12 fails
with `EALLOWGIT` (pre-commit/pre-commit#3758), so upgrade npm if you see that error.

## ⚠️ Dependency note (supply-chain)

The package is **`@ai-hero/sandcastle`** (Matt Pocock's "AI Hero" org; repo
`github.com/mattpocock/sandcastle`; `npm audit` → 0 vulnerabilities). Do **not** install the
bare name **`sandcastle`** — that is an unrelated, abandoned 2013 package that pulls
`lodash@2.4.2` and carries a **critical command-injection + prototype-pollution** advisory.
Name collision; verify the scope. This is why the engine (and its lockfile) is pulled from a
reviewed, tagged ref.

## Faithful to the cloud tasks

Each local task mirrors its child-repo cloud workflow, changing only *where* it runs. Both read the task's
model, permission mode, allowed and denied tools and turn limit from
[`claude-settings/settings.json`](claude-settings/settings.json): the local tasks through
the `local-setup.ts` of their use case, the cloud's `run-agent` through `claude-settings-cli.ts`. Where the two runs differ
on purpose, a task's `model` names one for `local` and one for `cloud`. Missing or invalid settings stop
the run before Claude starts.

- **explore** ← `.github/workflows/agent-explore.yml`: runs the hub's `explore` task skill
  (hub skills via `--add-dir`), inputs `.factory/ticket.md`
  (`# Ticket #<n>` / `## Title` / `## Body`) and `.factory/tickets.md`, output posted as an issue comment plus `sf:local`
  + `verdict:*` labels. The cloud stages the ticket's text as it was when it was labelled, and hands an
  easy-call to implement in its own step, the only one with `FACTORY_PAT`.
- **implement** ← `.github/workflows/agent-implement.yml`: runs the hub's `implement` task skill
  (hub skills via `--add-dir`), with a stronger model locally
  (a deliberate divergence; the local runner authenticates with a
  Claude **subscription**, gated by usage windows rather than per-token price, so the stronger model
  is the economical choice and needs fewer turns to land a brakes-green commit; opus draws harder on the
  same subscription windows a developer uses for interactive Claude Code; a cloud repo on the default Claude
  credential, a subscription token, has the same economics, but nothing reads the credential to pick
  the model), same `.factory/ticket.md` input, commit author
  `software-factory <software-factory@users.noreply.github.com>`, output = a draft PR on `main`
  with the agent's final message as the PR body. The deliberate **divergences** from cloud
  (ADR-0008): branch `sandcastle-implement/issue-N` (vs cloud `agent/implement/issue-N`); push/PR
  with the **dev's `gh` auth** (vs `FACTORY_PAT`); the brakes run **inside** the sandbox (vs on the
  cloud VM) but on the **same gate** — the agent's own `git commit`, via a pre-commit hook the runner
  installs under `core.hooksPath` (the inherited `.git/hooks/pre-commit` is unusable in Seatbelt — it
  execs the dev's host-Python hook, which the sandbox kills with "signal 6"). `sf:local` is stamped on
  the PR so the cloud review gate skips it. Locally `runImplement` chains the whole run. In the cloud no job that ran the
  agent gets `FACTORY_PAT`, because a git hook or a process the agent left behind could read it there. The agent's job
  runs `cloud.ts implement check <base> <head>` (`hand-off-work`) and uploads the commits as a git bundle with the
  agent's message; a `publish` job the agent never ran in fetches the bundle without checking it out (`receive-work`),
  runs the same check again and `cloud.ts implement publish` pushes exactly the commit that was checked
  (`implement-publish`). From the agent's job it takes only the work and the outcome of its check, which only the
  runner sets, so a process the agent left behind can't choose what is posted. The cloud never overwrites a branch that is already on GitHub; a local run replaces its
  own when nobody else pushed to it.
- **review** ← `.github/workflows/agent-review.yml`: runs the hub's `review` task skill, with a stronger model locally (same
  subscription-economics divergence as implement), hub skills via `--add-dir`, inputs `.factory/diff.patch`
  (PR diff vs its base branch) + `.factory/spec.md` (the tickets its `closes-ticket:<N>` and `part-of-ticket:<N>` labels name)
  + `.factory/base.sha` (the `code-review` fixed point) + `.factory/pr-body.md` (whose reasons for test gaps it judges),
  commit author `software-factory <…>`, output = the validated review report rendered as a PR comment, the PR
  marked **ready**, or labelled `review:changes-required` and kept draft when the verdict is `changes-required`. Same deliberate **divergences** as implement (ADR-0008): brakes **inside** the
  sandbox via the `core.hooksPath` hook; push/comment/ready with the **dev's `gh` auth** (vs
  `FACTORY_PAT`). Unlike implement, review acts on the PR's **own head branch** (not a fresh one) and
  pushes fixes **only if the agent made any**. It stops at a **ready
  PR** — never auto-merge. Locally `runReview` chains the whole review; in the cloud `prepareReview` and `publishReview`
  (`review-report-cli.ts`, through the `review-report` action) run in a `prepare` and a `publish` job, and the agent's
  job between them never gets `FACTORY_PAT`. That job runs `checkReviewWork` on its fixes and hands them off as a git
  bundle with the report (`hand-off-work`); the `publish` job fetches the bundle without checking it out
  (`receive-work`) and runs `checkReviewWork` on the named commit again before it pushes; work whose check failed in
  the agent's job is not pushed. Git and the checks get no
  credential at all, except for the fetch and the push (the `git` and push-check adapters). The prepared review travels as
  a job output, not a file, so that the agent can't change which commit its fixes are checked against. Only the cloud refuses a PR labelled `sf:local`.
- **retro** ← `.github/workflows/agent-retro.yml`: runs the hub's `retro` task skill over a closed
  factory PR's cycle. Both stage the same inputs in `.factory/retro/` through `stageRetro`
  and file through `fileRetroReport`, both in `interface.ts`. In the cloud the workflow runs the agent between two
  steps of `runRetroStep` (`cloud.ts retro stage` and `cloud.ts retro post`, through the `retro-report` action), after
  `cloud.ts retro close`, which says whether the PR was its ticket's last; `post`
  files nothing when the staged cycle it is given is unreadable or malformed. The `retro` job in
  `agent-explore.yml` runs the same agent after a `needs-a-human` or `blocked` verdict, staged by
  `cloud.ts retro stage-explore` from the explore report with no PR: `ticket.md`, `explore.md` and the ticket's
  explore runs. Its retro ticket names the explore run in place of a PR, and an open one stops a second. Locally
  `runRetro` chains the whole retro and `local.ts` only wires it to the real GitHub, sandbox and terminal. It is
  a dry run unless `--post`; the cloud always files. Bad arguments or settings, no Claude credential or two of them
  are refused before GitHub is contacted. Every refusal, a cycle that can't be retroed included, exits with 2. A crash, 10 silent minutes and the turn limit all end as
  one failure that files nothing, isn't retried and is explained in the run summary. A run that files stops before the agent when an open retro ticket
  already names the PR: close that ticket to file another. The cloud has no `.sandcastle/logs/`, so the cycle's local
  runs show as missing there.

Isolation (all four): a fresh named-branch git worktree (under the target repo's
`.sandcastle/worktrees/`), never the live working dir — implement/explore on a fresh per-issue
branch, review on the PR's own head branch, retro on `sandcastle-retro/pr-N`.
