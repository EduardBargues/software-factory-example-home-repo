# Glossary — Software Factory (shared)

Canonical, repo-independent vocabulary for the factory. Shared across every repo in this setup; repo-specific terms live in each repo's own `GLOSSARY.md` (see [`GLOSSARY-MAP.md`](./GLOSSARY-MAP.md)). Use these terms exactly; avoid the listed alternatives so agents and humans don't drift.

## Home-repo pattern

- **Home repo** — the hub repository holding shared skills, shared docs/vocabulary, versioned agent config, and pointers to the child repos. Where humans launch *interactive* cross-repo agent sessions. Runs **automated checks** on its own code and a review run on each of its PRs, but no other factory task. _Avoid: meta-repo, root repo._
- **Child repo** — a repository the home repo points at; keeps its own code, history, CI, and tickets. _Avoid: spoke, sub-repo._
- **Pointer** — a one-line entry for a child repo in the home repo's agent instructions: name, purpose, local path, and a clone-from-remote fallback. Not a submodule. _Avoid: link, reference._
- **Shared check** — an automated check authored once in the home repo for a stack (or for every stack) and pulled by child repos at a pinned ref; never copied. _Avoid: lint script, hook script._
- **Shared skill** — a first-party skill authored once in the home repo and consumed by every repo. _Avoid: global skill._
- **Task skill** — the **shared skill** holding a **task**'s whole procedure (`explore`, `implement`, `review` and `retro`). A person runs it by hand and the factory runs the same skill, so a hand run and a factory run do the same thing. Stack-independent. _Avoid: task procedure, task rubric._
- **Task prompt** — what the factory adds to a **task skill** to run it unattended: it names the skill to run, its staged inputs and its output contract, and holds no procedure. One per **task** and **stack**, authored in the **home repo**. _Avoid: agent prompt, system prompt, inline prompt._
- **Stack** — the toolchain family a **child repo** belongs to; it selects which **task prompt** set the repo uses. Carries type-level concerns baked into the prompt (brakes, test conventions, code smells, safety constraints); repo-level specifics live in that repo's own docs. _Avoid: repo type, profile, flavor, language._
- **Release** — moving `v0` to a `main` commit of the **home repo** that passed the **brakes**, so every **child repo** picks it up. _Avoid: deploy (that is a task), publish._
- **Stack template** — the starting files for a new **child repo** of one **stack**, kept in the home repo and copied once when the repo is created. Carries no comments. After creation the child owns its copy; unlike a **shared check** or **shared skill**, nothing is pulled from it later. _Avoid: reference child, boilerplate, skeleton (that's an interface with no implementation yet)._

## Factory structure

- **Factory** — a system of agents that turns tickets, PRs, and schedules into merged (and eventually deployed) code on remote infrastructure.
- **Service** — a slot in the factory filled by a product: ticket tracker, ticket source, git host, runner, orchestrator, observability platform.
- **Ticket tracker** — where tickets live, and the factory's human interface: humans schedule work by filing tickets and talk to agents in their comments. _Avoid: issue tracker, ticket manager, project board._
- **Ticket source** — anything outside the factory that files tickets in the **ticket tracker**: a feedback button, a monitor, an error tracker. Distinct from a **data source**. _Avoid: data source, trigger source, intake._
- **Git host** — where branches, PRs, and reviews live. _Avoid: code host, forge, repo._
- **Runner** — any disposable machine a **run** executes on, long-lived or not; nothing on it survives the run. The *local runner* is the confined part of a developer's machine a run executes in, the *cloud runner* a CI virtual machine. _Avoid: server, host, box, compute, sandbox._
- **Orchestrator** — receives triggers, starts runs on runners, records what's queued, in flight or finished. _Avoid: dispatcher, scheduler, control plane._
- **Observability platform** — where a human sees what happened inside each run: its logs, traces and status. _Avoid: observability, logs, monitoring, dashboard._
- **Harness** — the coding agent a run drives, behind a single swappable agent definition every task imports.

## Local factory

- **Local factory** — running the factory's **tasks** on the **local runner**, **coexisting** with the cloud. Its code is **pulled** from the home repo, not copied. _Avoid: local SF._
- **Local factory engine** — the local factory's code, authored once in the home repo and pulled at the pinned ref; never committed to a child repo.
- **Local factory seed** — the one irreducible part a child repo carries: it verifies prerequisites, pulls the **engine** into the **per-ref cache**, and delegates. Kept as thin and stable as possible so the pulled parts carry the churn. _Avoid: bootstrap, stub._
- **Local factory per-ref cache** — the per-version working copy of the **engine** on a developer's machine, cloned and installed once and reused across repos and poll ticks. _Avoid: cache._

## Work units

- **Goal** — an issue with no parent: what we want to achieve, why, and where it came from. It carries the impact, effort and **factory aspect** labels. It holds **milestones** and **tickets**, and closes when it is achieved. A spec or a wayfinder map is a goal unless it sits under another one. A **retro** ticket is a goal too: improve the factory with what one **cycle** or session showed, its proposals being the **tickets**. _Avoid: epic, initiative, objective._
- **Milestone** — a **goal**'s sub-issue that is itself split into **tickets**: one step towards the goal. Its body says precisely what to do; the why stays in the goal, and labels are optional. A small goal needs no milestones and holds its tickets directly. _Avoid: phase, sub-goal, the ticket tracker's milestones feature._
- **Ticket** — one behaviour a **cycle** can build. It always has a parent: a **goal** or a **milestone**. Work too small to deserve a goal gets a **fix now** instead. _Avoid: issue (the ticket tracker's object it lives in)._
- **Fix now** — work too small to deserve a **goal**, done without a **ticket**: inside the work in progress, or in a new session through a handoff. _Avoid: one-off ticket, chore._
- **Task** — a kind of work the factory performs, defined once and run many times: explore, implement, review, retro, deploy. _Avoid: job, workflow, action, as names for the task._
- **Trigger** — the event that starts a run: a label change, a push to a PR, a clock, or another run.
- **Cycle** — one **ticket**'s trip through the factory: explore → implement → review, ending when its last PR is merged or closed, or earlier when explore's verdict is `needs-a-human`, `blocked` or `already-built`.
- **Frontier** — the open, unblocked, unclaimed **tickets**: the ones a **cycle** can start now.
- **Run** — one execution of a task on one runner, from trigger to finish, treated as a black box. A run never waits for a human. _Avoid: session._
- **Verdict** — the explore run's classification of a ticket: `easy-call`, `needs-a-human`, `blocked`, or `already-built` (the behaviour exists; the explore run closes the ticket as completed).
- **Review verdict** — the review run's outcome for a PR: `good-as-is` (nothing to fix), `fixed` (it committed fixes), or `changes-required` (a blocking, security or impact finding, or an unmet spec criterion, it would not fix). _Avoid: verdict alone (that is explore's)._
- **Ticket label** — a PR's link to its **tickets**: `part-of-ticket:<N>` while the ticket has PRs left after this one, `closes-ticket:<N>` for its last PR, or both when a PR is part of one ticket and closes another. Every PR carries one, a check refuses a PR without it, and the factory closes a `closes-ticket` ticket when its PR merges. The PR body names the ticket only as a plain link. _Avoid: `Closes #N`, `Fixes #N` (the git host's closing keywords; the factory doesn't read body text)._
- **Label (`agent:*`)** — the trigger for a task and the hand-off between tasks. A human applying one gives an **approval**.
- **Approval** — a human's yes that lets the factory go on: applying an `agent:*` label, or accepting a one-way door's design before it is built.

## PR lifecycle

A PR moves **draft → in review → merged by the factory**, **ready for human review** or **changes required → merged or closed**. The factory merges a PR whose review verdict is `good-as-is` or `fixed`, unless it holds a one-way door no human approved or its **blast radius** isn't `small`; every other merge and every close stays a human decision, and the local factory never merges.

- **Draft PR** — a PR not yet offered for human review. Implement opens every PR as one.
- **In review** — a PR whose review run is in progress.
- **Ready for human review** — a PR whose review verdict is `good-as-is` or `fixed` and that waits for a human: in the cloud factory, because it holds a one-way door no human approved or has a blast radius that isn't `small`; in the local factory, which never merges, whatever its door. Review fixes don't make a separate state. _Avoid: reviewed, PR ready._
- **Changes required** — a PR whose review verdict is `changes-required`. It stays a draft PR, labelled `review:changes-required`, until a human acts on it. _Avoid: blocked (that is an explore verdict)._

## Quality & control

- **Brake** — a control that stops a bad change. Three brakes, cheapest to most expensive: automated check, automated review, human review.
- **Brake settings** — the settings that decide how strict each **automated check** is. An implement or review **run** can only raise the coverage floor; a human changes the rest. _Avoid: brake config, lint config._
- **Accelerator** — a mechanism that raises throughput; every **trigger** is an accelerator. Add one only once the brakes are trusted (*accelerate only once you can brake*). _Counterpart of: brake._
- **Automated check** — the first brake; deterministic. Fails the same way every time. Push every mechanizable rule down to this layer.
- **Automated review** — the second brake; the review run that `agent:review` or a push to a PR carrying it starts, or, in the home repo, opening a PR or any push to it. It posts the required check `review / verdict`, which passes only when its review verdict is `good-as-is` or `fixed`. Probabilistic (it is an agent).
- **Human review** — the third brake; a person before the merge. The most expensive; use `/retro` to move its catches to a lower brake.
- **Lint rule** — an automated check that encodes a rule the built-in checks cannot express. The preferred home for a mechanizable rule.
- **Coding standard** — a **fuzzy** rule the **review** run enforces, for a thing no check can express. Per-repo. Grown and pruned via `/retro`; no run edits it.
- **No-op** — a standard line you can delete with no change to agent output. Cut it.
- **Sediment** — stale, duplicate, or contradictory standards. Prune them.
- **Trust ladder** — the more you trust agents, the more of them run at once. Each rung is earned as `/retro` shows the brakes hold.
- **HITL** (human in the loop) — a step a human takes part in before the factory goes on. _Counterpart of: AFK._
- **AFK** (away from keyboard) — a step the factory runs with no human. Removing a step's human gate is *flipping it to AFK*, done once `/retro` shows agents handle it.
- **Blast radius** — how far a change reaches, if it is wrong: `small`, `medium` or `large`. Explore classes it from the ticket, before the build, and the factory merges a PR only when explore classed it `small`; the PR body's Blast Radius line doesn't count.
- **Human sample** — every tenth PR the factory merges in a repo, labelled `sample-me` for a human to read after the merge; human merges don't count.
- **Two-way door / one-way door** — a reversible vs hard-to-reverse change; drives auto-merge eligibility. Creating or changing a **deep module**'s **interface** is a one-way door. A human approves a one-way door before it is built, from its design, not from the PR.

## Feedback loop

- **Retro (`/retro`)** — the task that audits an interactive session or a ticket's **cycle** and ends in a **retro report**: every finding, except one already fixed or matching an **out-of-scope record**, as a proposal naming the cheapest layer where a change would have caught it, ranked by impact over effort.
- **Factory aspect (`factory-aspect:*`)** — a quality of the factory that a **goal** improves: `autonomy` (needs the human less), `quality` (more correct changes), `reliability` (fewer failed, timed-out or stuck runs), `speed` (shorter cycles), `cost` (fewer tokens or dollars), `security` (resists leaks, injection and excess permissions), `legibility` (easier for the human to understand). A factory goal carries every aspect it improves; on its milestones and tickets they are optional, and product goals carry none. _Avoid: category, area, theme._
- **Ticket record** — the numbers kept for one finished **ticket**: **stops**, coverage, failed runs, agent minutes, dollars, the time from asking to merged, and when each kept run started and finished. Written once its last PR is merged or closed and its retro and the scoring of its tests have ended, and read as a trend, never a target. _Avoid: scorecard, cycle metrics, roll-up._
- **Defect rate** — the share of merged **tickets** that a **bug ticket** names as its cause. The ticket records page works it out from the bug tickets, so no ticket record keeps it. _Avoid: escape rate, bug rate._
- **Bug ticket** — a **ticket** asking to fix a bug. Once the ticket whose change caused the bug is known, it names it with a `Caused by #N` line in its body. _Avoid: defect ticket, incident._
- **Factory map** — the one page showing a ticket's whole cycle through the factory, with every label, task, brake and the ADR behind each. _Avoid: overview, docs site._
- **Stop** — a point where a **ticket** waits for a human because a **run** could not carry on: a `needs-a-human` **verdict**, a `changes-required` **review verdict**, or a PR closed without merging before its ticket's last PR. Merging is not a stop. _Avoid: override, intervention._
- **Out-of-scope record** — the durable note, one per rejected idea, of what was rejected and why, with every ticket or retro proposal that asked for it. Explore and `/retro` read them so a rejected idea is not raised again. Not for things already built. _Avoid: wontfix list, rejection log._
- **Lint baseline** — the committed per-file count of a lint rule's known violations. Counts may only go down, and any new violation fails. The lint rule ratchet works it down to zero. _Avoid: allowlist, ignore file._
- **Ratchet list** — the committed list of files that don't follow a new rule yet. The rule's check skips them, and entries may only be removed. _Avoid: allowlist, ignore file._
- **Lint rule ratchet** — rolling a new lint rule over an existing repo: each day fix one failing case, until the rule is safe everywhere.
- **Regression guard** — a test added with a bug fix. It stops the bug from returning.
- **Data source** — a part of the agent environment it reads to verify its work: logs, a database, the UI, the ticket tracker. Distinct from a **ticket source**.

## Tests

**Module**, **interface**, **seam** and **adapter** mean what the `codebase-design` shared skill says. It also defines implementation, depth, leverage and locality.

- **Module** — anything with an **interface** and an implementation, at any scale: a function, a file, a folder. _Avoid: unit, component._
- **Interface** — everything a caller must know to use a **module** correctly: its types, but also its errors, the order of its calls and the settings it needs. _Avoid: API, signature._
- **Deep module** — a **module** with a lot of behaviour behind a small **interface**, that can be assessed independently of the rest of the codebase: a named folder holding its **interface file** and at least one file behind it. _Avoid: package._
- **Interface file** — the one file a **deep module**'s **interface** lives in; it holds no logic. The module's callers and its tests enter only there; everything behind it, **adapters** included, is covered through the module's **scenarios** and never tested on its own. _Avoid: seam file._
- **Plan** — the PRs a **ticket** ships as, when it needs several: a `## PRs` section of tick boxes in landing order and the three views of the `show-me` skill (data flow, files, calls), kept as one marked comment on the ticket. Implement writes it, and each merged PR ticks its item there. Each PR's body links to it and names the items it delivers and the parts of the views they advance. _Avoid: PRs checklist, milestones (a milestone is a goal's sub-issue)._
- **Skeleton** — a **deep module**'s **interface** merged before its implementation: every call gets a clear "not built yet" answer, and nothing that already works calls it. _Avoid: stub (that's a test double), placeholder._
- **Seam** — the place where an **interface** lives, and where behaviour can be altered without editing that place. Use it for the location, and **interface** for what is there. _Avoid: boundary._
- **Use case** — one complete thing the factory does, such as reviewing a PR, made of **steps**. Each **task** is one use case. It holds the decisions and reaches each technology only through an **adapter**. _Avoid: service, handler, workflow._
- **Step** — one part of a **use case** that a caller can also run alone, such as staging a **cycle** or filing a **retro report**. _Avoid: phase, stage (that is what retro does to a cycle)._
- **Adapter** — a concrete thing that satisfies an **interface** at a **seam**. One that reaches a technology takes and returns typed values, makes no decisions and never calls another adapter. _Avoid: client, gateway, wrapper._
- **Scenario** — one test that drives a **deep module** through its **interface** and checks what a caller or the outside world can see. Only external dependencies are **fakes**. _Avoid: unit test, test case._
- **DSL** (domain-specific language) — optional helpers that let a **deep module**'s **scenarios** read as sentences (`given`, `when`, `then`). Older tests use one; new tests don't need it.
- **Fake** — the **adapter** tests use in place of an external dependency, never in place of our own code. It answers as the real one would and records what it was asked. _Avoid: mock, stub._
- **Composition root** — a thin entry point (a script, a CLI, `__main__`) that only wires real dependencies into a **deep module**'s **interface**. Scenarios drive the interface, not the root, and coverage leaves roots out. _Avoid: main, wrapper._
- **Mutation testing** — grading the tests by breaking the code on purpose, one small change at a time, and checking whether a test fails. Coverage shows which code the tests ran; mutation testing shows whether they would notice a bug in it.
- **Changed line** — a line a branch added or edited in code that coverage counts; a line it only moved doesn't count. A PR's **test gaps** come only from these. A PR's size is every **mutant** in the files it touches, though CI still refuses one only on the mutants that break its changed lines. _Avoid: diff line, touched line._
- **Mutant** — one deliberate breakage of the code. It is **caught** when a test fails, and a **surviving mutant** when none does, including when no test runs that code. A surviving mutant is either a real gap, behaviour that could break unnoticed, or noise, such as a reworded log message. It is **new** when it breaks a **changed line**, and **old** when it is elsewhere in a file the branch touched, including on a line the branch only moved. _Avoid: mutation (for the breakage)._
- **Test gap** — a new **surviving mutant** on a PR, whether a real gap or noise. It is **answered** when the PR body gives its reason under `**Left:**`, and a PR can't merge while one is unanswered. A mutant marked not worth a test, with its tool's directive in the code, isn't graded, so it is never a test gap. _Avoid: hole, miss._
- **Grading** — CI's answer for one commit of a PR: graded, with its **mutation score**; nothing to grade; too big to grade, when the PR is over the **grading budget**; or skipped, with the reason. The review report shows it, and the agent never writes it. _Avoid: grade (for the answer)._
- **Grading budget** — how many **mutants** a PR's **grading** may run, set per repo and per language so a PR's CI stays short. CI counts the mutants before it grades, and refuses a PR far over the budget without grading it. _Avoid: size limit, line cap._
- **Mutant cap** — how many **mutants** one code file may hold: its repo's **grading budget** for the file's language, so a PR can grade any file whole. A brake fails a code file over it, which is then split along a seam. _Avoid: file limit, mutant budget._
- **Mutation score** — the share of **mutants** the tests caught. It is the factory's measure of how good tests are. It covers the lines the branch changed; the whole of every touched file, before and after the change, of one named file, or of the whole repo on request. Code left out of coverage, such as a **composition root**, doesn't count. It blocks a PR only when it falls below the file's **mutation baseline** without a reason; an unanswered **test gap** always does. _Avoid: kill rate._
- **Mutation baseline** — the **mutation score** of each graded file, kept on its own branch of the repo and set from a PR's **grading** when it merges. CI fails a PR that scores a file it touches, or whose code its changed tests ran, below it, unless the PR body gives a reason. _Avoid: ratchet file, floor._

## Comments

Code comments are banned. An existing comment is one of these four kinds, and the first match wins: Excuse > Decision record > Stale comment > Tautology.

- **Tautology** — a comment that repeats what the code already says. Delete it.
- **Excuse** — a comment that justifies a hacky implementation, letting it survive and spread. Delete it and file an issue for the hack. _Avoid: workaround note._
- **Stale comment** — a comment describing code, history or plans that no longer hold. Delete it.
- **Decision record** — a comment explaining a non-obvious *why*. It moves to an ADR, the code, or the commit/PR. _Avoid: rationale._

## Escalation (grilling)

- **Grilling session** — a convened, multi-participant conversation in a messaging **thread** where humans and the agent grill a `needs-a-human` ticket to shared understanding, then synthesize a spec and tickets. Unlike a **run**, it *waits for humans*. _Avoid: chat._
- **Grill-bot** — the always-on bot that hosts grilling sessions and writes the result back to a child repo as factory-ready tickets. _Avoid: slackbot, agent service._
- **Frontier (grilling)** — the decisions whose prerequisites are already settled: the questions askable *now*. The session ends when it is empty; distinct from the **frontier** of tickets.
