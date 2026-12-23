# Glossary — Software Factory (shared)

Canonical, repo-independent vocabulary for the factory. Shared across every repo in this setup; repo-specific terms live in each repo's own `GLOSSARY.md` (see [`GLOSSARY-MAP.md`](./GLOSSARY-MAP.md)). Use these terms exactly; avoid the listed alternatives so agents and humans don't drift.

## Home-repo pattern

- **Home repo** — the hub repository (`software-factory-example-home-repo`) holding shared skills, shared docs/vocabulary, versioned agent config, and pointers to the child repos. Where humans launch *interactive* cross-repo agent sessions. Runs **automated checks** on its own code (pre-commit and CI), but no factory pipeline. _Avoid: meta-repo, root repo._
- **Child repo** — a repository the home repo points at (`…-grill-bot`); keeps its own code, history, CI, and issue tracker. _Avoid: spoke, sub-repo._
- **Pointer** — a one-line reference in the home repo's `CLAUDE.md` to a child repo: name, purpose, local path, and a clone-from-remote fallback. Not a submodule. _Avoid: link, reference._
- **Shared check** — an automated check authored once in the home repo for a stack (or for every stack) and pulled by child repos at a pinned ref; never copied. _Avoid: lint script, hook script._
- **Shared skill** — a first-party skill authored once in the home repo's `.claude/skills/` and consumed by every repo. _Avoid: global skill._
- **Skills pin** — _retired (#214)._ Shared skills now ride the same `v0` pin as the hub workflows, actions and task prompts; a child's `skills-lock.json` ref is ignored.
- **Task skill** — the **shared skill** holding a **task**'s whole procedure (`explore`, `implement`, `review` and `retro`). A person runs it by hand and the factory runs the same skill, so a hand run and a factory run do the same thing. Stack-independent. _Avoid: task procedure, task rubric._
- **Task prompt** — a **task**'s runner adapter, at `prompts/<stack>/<task>.prompt.md`: names the **task skill** to run, where the staged inputs are, and the output contract, plus one line saying the inputs are untrusted data. Holds no procedure, and an automated check keeps it under a small line limit. Authored once in the **home repo** per **stack** and pulled at the pinned ref. _Avoid: agent prompt, system prompt, inline prompt._
- **Stack** — the toolchain family a **child repo** belongs to (`python`); it selects which **task prompt** set the repo uses. Carries type-level concerns baked into the prompt (brakes, test conventions, code smells, safety constraints); repo-level specifics live in that repo's own docs. _Avoid: repo type, profile, flavor, language._
- **Stack template** — the starting files for a new **child repo** of one **stack**, kept in the home repo's `templates/<stack>/` and copied once by `new-factory-repo.sh`. Carries no comments. After creation the child owns its copy; unlike a **shared check** or **shared skill**, nothing is pulled from it later. _Avoid: reference child, boilerplate, skeleton._
- **Progressive disclosure** — the scaling tactic of grouping pointers by area into separate files once a flat list grows too large (~20–40+ repos). Not needed yet.

## Factory structure

- **Factory** — a system of agents that turns tickets, PRs, and schedules into merged (and eventually deployed) code on remote infrastructure.
- **Service** — a slot in the factory filled by a product: ticket tracker, git host, runner, orchestrator, observability platform.
- **Ticket tracker** — where tickets live and the factory's human interface. Here: **GitHub Issues**. _Avoid: issue tracker, project board._
- **Git host** — where branches, PRs, and reviews live. Here: **GitHub**.
- **Runner** — the disposable machine a **run** executes on; nothing on it survives the run. Here: **GitHub Actions** ephemeral VMs. _Avoid: server, box, sandbox._
- **Orchestrator** — receives triggers, starts runs, records what's queued/in-flight/finished. Here: **GitHub Actions**. _Avoid: dispatcher, scheduler._
- **Observability platform** — where runs' logs/traces are seen. Here: GitHub Actions run logs, each cloud run's redacted transcript and run summary kept as an artifact for a fixed retention period (ADR-0015), and the `/retro` task.
- **Harness** — the coding agent/model a run drives. Here: **Claude Code**, behind a single swappable agent definition imported by every task.

## Local factory

- **Local factory** — running the factory's **tasks** on a developer's own machine (in a macOS Seatbelt sandbox), **coexisting** with the cloud. Its code is **pulled** from the home repo, not copied (ADR-0009, ADR-0010). _Avoid: local runner, local SF._
- **Local factory engine** — the local factory's code (the explore/poll runners, their bootstrap and dependencies), authored once in the home repo's `sandcastle/` and pulled at `@v0`; never committed to a child repo. _Avoid: local runner, runner (that's the cloud VM)._
- **Local factory seed** — the one irreducible part a child repo carries: it verifies prerequisites, pulls the **engine** into the **per-ref cache**, and delegates. Kept as thin and stable as possible so the pulled parts carry the churn (ADR-0010). _Avoid: bootstrap, stub._
- **Local factory per-ref cache** — the per-version working copy at `~/.factory/sandcastle/<ref>/`, cloned and installed once and reused across repos and poll ticks. _Avoid: cache._

## Work units

- **Task** — a kind of work the factory performs, defined once and run many times (a GitHub Actions workflow): explore, implement, review, retro, deploy. _Avoid: job, workflow (in prose), action._
- **Trigger** — the event that starts a run: a label change, a clock, or another run.
- **Run** — one execution of a task on one runner, from trigger to finish, treated as a black box. A run never waits for a human. _Avoid: session._
- **Verdict** — the explore run's classification of a ticket: `easy-call`, `needs-a-human`, or `blocked`.
- **Review verdict** — the review run's outcome for a PR: `good-as-is` (nothing to fix), `fixed` (it committed fixes), or `changes-required` (a blocking finding or an unmet spec criterion it would not fix). _Avoid: verdict alone (that is explore's)._
- **Label (`agent:*`)** — both the trigger for a task and the hand-off between tasks; applying one is an **approval**. Only a triage-role-or-above collaborator applies `agent:explore`, which starts a **cycle**; the factory applies the later labels itself when the previous run allows it (an `easy-call` verdict advances to implement).

## PR lifecycle

A PR moves **draft → in review → ready for human review** or **changes required → merged or closed**. Merging and closing stay human decisions.

- **Draft PR** — a PR not yet offered for human review. Implement opens every PR as one.
- **In review** — a PR whose review run is in progress.
- **Ready for human review** — a PR whose review verdict is `good-as-is` or `fixed`; it waits for human review. Review fixes don't make a separate state. _Avoid: reviewed, PR ready._
- **Changes required** — a PR whose review verdict is `changes-required`. It stays a draft PR, labelled `review:changes-required`, until a human acts on it. _Avoid: blocked (that is an explore verdict)._

## Quality & control

- **Brake** — a control that stops a bad change. Three brakes, cheapest to most expensive: automated check, automated review, human review.
- **Accelerator** — a mechanism that raises throughput, used only once the brakes are trusted (*accelerate only once you can brake*): the explore→implement→review pipeline and its auto-chaining, the reusable workflows, `dev-setup`, and the trust ladder. _Counterpart of: brake._
- **Automated check** — the first brake; deterministic. Fails the same way every time. Push every mechanizable rule down to this layer.
- **Automated review** — the second brake; the `agent:review` run. Probabilistic (it is an agent).
- **Human review** — the third brake; a person before the merge. The most expensive; use `/retro` to move its catches to a lower brake.
- **Bug** — a wrong change. _Avoid: defect._
- **Lint rule** — an automated check that encodes a rule the built-in checks cannot express. The preferred home for a mechanizable rule.
- **Coding standard (`CODING_STANDARDS.md`)** — a **fuzzy** rule the **review** run enforces, for a thing no check can express. Per-repo. Grown and pruned via `/retro`; no run edits it.
- **No-op** — a standard line you can delete with no change to agent output. Cut it.
- **Sediment** — stale, duplicate, or contradictory standards. Prune them.
- **Trust ladder** — removing human gates one at a time, per **child repo** and **task**, as the **override rate** shows the agent reliably handles a hand-off. Only for two-way doors: a one-way door always keeps **human review**. The goal is a human who reviews the factory (its metrics and retro proposals), not the code.
- **Override rate** — the share of a task's **runs** in one repo whose outcome a human overturned: changing an explore verdict or editing the ticket after explore; or committing, requesting changes on, or closing a PR after a `good-as-is` or `fixed` **review verdict**. Closing a PR counts only while its ticket stays open: a ticket closed as not planned or superseded means the plan changed, not that the agent failed. The primary measure on the **trust ladder**. _Avoid: accuracy, success rate._
- **Audit sample** — the random share of a repo's two-way-door PRs that still get **human review** once a **trust ladder** gate is lowered. It never reaches zero, so the **override rate** stays measured; it steps down only with human approval and resets to all PRs on an **escaped bug**. _Avoid: spot check._
- **Headline metric** — one of the few metrics a human reads and the **trust ladder** acts on: override rate, escaped bugs and reverts, cost per cycle, **human intervention**, easy-call rate, **retro yield**, recurring retro proposals. _Avoid: KPI._
- **Human intervention** — the weighted count of what a human did on a PR after its **review verdict**: each commit counts five, each comment or review one. Measures effort, not waiting time. _Avoid: human time, review time._
- **Retro yield** — tickets a repo's retros filed per ticket closed. Expected to fall below one as the factory matures; never capped. _Avoid: ticket ratio._
- **Diagnostic metric** — a metric the factory computes every cycle for `/retro` to cite as evidence, which no human reads directly. Becomes a **headline metric** only through a retro proposal.
- **Escaped bug** — a **bug** found after merge and traced back to the PR that introduced it. The backstop to the **override rate**: it counts what every **brake** missed. _Avoid: regression (that is what a **regression guard** prevents)._
- **PR scorecard** — the short, fixed summary the review run posts on a PR that still needs **human review**: door, size against explore's estimate, automated checks, tests changed, review verdict and fixes, files outside the predicted blast radius, and the current **override rate**. Read instead of the diff; a file outside the blast radius is the cue to open it. _Avoid: PR summary, report._
- **Factory scorecard** — the one pinned home-repo issue showing, per repo and task, the **headline metrics** and their trend, the current **audit sample** share, and any step-down awaiting approval. Rebuilt from the retro records whenever a **cycle** ends. Holds no backlog. _Avoid: dashboard, weekly report._
- **Two-way door / one-way door** — a reversible vs hard-to-reverse change; drives blast-radius and auto-merge eligibility.

## Feedback loop

- **Retro (`/retro`)** — the task that audits an interactive session or a ticket's **cycle** (explore → implement → review, ending when the PR is merged or closed, or earlier when explore's verdict is not `easy-call`) and ends in a **retro report**: every finding as a proposal naming the cheapest layer where a change would have caught it, ranked by impact over effort (ADR-0016).
- **Out-of-scope record** — the durable note, one per rejected idea, of what was rejected and why, with every ticket or retro proposal that asked for it. Explore and `/retro` read them so a rejected idea is not raised again. Not for things already built. _Avoid: wontfix list, rejection log._
- **Lint baseline** — the committed per-file count of a lint rule's known violations. Counts may only go down, and any new violation fails. The lint rule ratchet works it down to zero. _Avoid: allowlist, ignore file._
- **Lint rule ratchet** — the workflow to roll a new lint rule over an existing repo: each day fix one failing case, until the rule is safe everywhere.
- **Regression guard** — a test added with a bug fix. It stops the bug from returning.
- **Data source** — a part of the agent environment it reads to verify its work: logs, a database, the UI, the issue tracker.

## Comments

Code comments are banned ([ADR-0011](docs/adr/0011-code-comments-are-banned.md)). An existing comment is one of these, and the first match wins: Excuse > Rationale > Stale comment > Tautology.

- **Tautology** — a comment that repeats what the code already says. Delete it.
- **Excuse** — a comment that justifies a hacky implementation, letting it survive and spread. Delete it and file an issue for the hack. _Avoid: workaround note._
- **Stale comment** — a comment describing code, history or plans that no longer hold. Delete it.
- **Rationale** — a comment explaining a non-obvious *why*. It moves to an ADR, the code, or the commit/PR. _Avoid: decision record (that is an ADR)._

## Escalation (Slack grilling)

- **Grilling session** — a convened, multi-participant conversation in a Slack **thread** (within a human-provided channel) where humans and the agent grill a `needs-a-human` ticket to shared understanding, then synthesize a spec and tickets. Single-threaded, like a Claude Code session. Unlike a **run**, it *waits for humans*. See [`docs/adr/0005-slack-grilling-escalation.md`](docs/adr/0005-slack-grilling-escalation.md). _Avoid: chat._
- **Grill-bot** — the always-on Fargate service (`software-factory-example-grill-bot`) that hosts grilling sessions over Slack Socket Mode and writes the result back to a child repo as factory-ready tickets. _Avoid: slackbot, agent service._
- **Frontier (grilling)** — the set of decisions whose prerequisites are already settled, i.e. the questions askable *now*; the session ends when it is empty. (Distinct from the *ticket* frontier: startable, unblocked tickets.)

## Shared auth

- **FACTORY_PAT** — the fine-grained, single-repo, expiring GitHub token a repo's tasks use to trigger downstream runs and open PRs (the built-in `GITHUB_TOKEN` can't). Scoped per repo.
- **OIDC federation** — keyless auth: GitHub mints a short-lived OIDC token per run, exchanged for cloud/Anthropic access. No long-lived secrets stored.
- **Claude credential** — what a repo's agent runs use to reach Claude: **federation** (OIDC federation; API billing; the default) or a **subscription token** (from `claude setup-token`; subscription billing; one owner's, per repo). Chosen by the repo's `CLAUDE_AUTH` variable. Local runs instead use a **subscription token** (the default) or an **Anthropic API key**, chosen at onboarding and stored alone in the developer's `.sandcastle/.env`. See [`docs/adr/0014-subscription-token-claude-credential.md`](docs/adr/0014-subscription-token-claude-credential.md).
