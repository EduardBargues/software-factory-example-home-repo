# Tests drive each deep module only through its interface

Every test in the home repo, Python or TypeScript, is a **scenario** that drives one **deep module** through its single **interface** and checks what went outside or what was stored. Files that share a scope, or depend on each other for it, form one deep module; code several deep modules use belongs to none and has no tests of its own. A deep module's tests sit in one folder, `tests/<module>/` in Python and `sandcastle/tests/` for the engine, and may span several named files. The tests treat the factory as a black box: nothing behind an interface is tested on its own. Scripts and CLIs are thin **composition roots** that wire real dependencies into the interface, so a deep module reached both locally and from a cloud workflow (retro: `local.ts` and `cloud.ts`) is tested once. Only external dependencies (`gh`, the `claude` CLI, `git`, the SDK) are faked, never our own code. Every deep module is a named folder, and its interface is always the file `interface.ts` (engine) or `interface.py` (Python), which holds no logic and only hands over to at least one file behind it. So a deep module has at least two files, however small: every one has the same shape, and an agent never has to decide where the logic or the entry point goes.

The engine is one deep module that holds every **use case** (ADR-0023); each Python check is a deep module of its own. A use case is made of **steps** and rules (plain logic that touches no technology). Each factory task (explore, implement, review, retro) is one use case. A local run chains its steps in one process; in the cloud the GitHub workflow runs the agent itself, so the interface also offers the steps it calls. The engine has three composition roots: `onboard.ts` (which every child repo's seed calls), `local.ts` (runs a whole use case) and `cloud.ts` (runs one step). A use case reaches each technology only through an **adapter**, one per technology, typed in and out. The use cases share the adapters. Adapters have no tests of their own: scenarios fake the technology itself (GitHub's HTTP answers, the `claude` CLI), so every adapter runs for real. The GitHub adapter uses Octokit (`@octokit/rest`), GitHub's typed client, instead of the `gh` CLI. Grill-bot already splits its code this way.

> **Update:** ADR-0023 "The engine is one app with independent use cases" replaces one deep module per use case, and limits this decision to the home repo. Child repos choose their own structure. The options below are as first considered.

> **Update (2026-12-28):** tests no longer need given/when/then, a DSL, a `test_when_` name or the split between **world** and **state**. A test can be written however its author likes, as long as it drives the code through an interface and fakes only the technologies the code uses. Mutation testing (ADR-0021) now shows whether tests would notice a bug, which the format never did. The cost is accepted: the suite no longer has to read as a description of the factory. Older tests keep their format. The ban on adapter tests stays, with evidence: in grill-bot#163 "Scenarios catch a wrong issue, repo setting or external command", 23 of 27 breakages went unnoticed before and none after, without a single adapter test.

## Considered options

- **Keep testing helpers one by one.** Rejected: 145 engine tests nobody can follow, coupled to internals, and each refactor rewrites them.
- **One interface per caller** (a local and a cloud entry point per deep module). Rejected: every scenario would be written twice.
- **Each repo declares its interface files in a setting.** Rejected: a list to maintain or forget, where a fixed name lets a person or a check find the interface from the folder alone.
- **Call the file `seam.ts`.** Rejected: a seam is only the place an interface lives, and the file holds the interface itself.
- **Let a small deep module be a single interface file.** Rejected: the interface file would hold logic in some and not in others.
- **A GitHub deep module with its own interface and tests.** Rejected: with GitHub's HTTP answers faked, it would add an interface and a second set of scenarios for code the other scenarios already run.
- **Fake the adapter instead of the technology.** Rejected: the fake can drift from the real adapter, and a bug in the adapter passes every deep module's tests.
- **Keep the `gh` CLI behind the adapter.** Rejected: its answers are untyped text. `gh` stays for logging in, for the token (`gh auth token`) and, at first, for downloading artifacts, which it unpacks.
- **Octokit's retry plugin.** Rejected: it also retries a create after a 502, which can file an issue twice. The engine keeps its own rule.
- **A use case per step.** Rejected: a local run would be a use case that calls other use cases.
- **Every deep module has its own adapter for each technology.** Rejected: explore, implement and review would each repeat reading a ticket and editing its labels.
- **Exactly one test file per deep module.** Rejected: several named files, or a `tests/` subfolder, read better for a large one.
- **Keep given/when/then for readability** (2026-12-28). Rejected: it made tests longer and said nothing about whether they catch bugs.
- **Enforce outside-vs-inside assertions mechanically.** Rejected for now: kept as a convention (a `then` reads either the world or the state) until it proves it drifts.

## Consequences

- Deleting helper tests can lose coverage, so a coverage baseline that only rises lands before the first migration, and unmigrated test files sit on a ratchet list that only shrinks.
- Composition roots are excluded from coverage, as Python's `__main__` already is.

> **Update (2026-12-30):** the last unmigrated engine test is gone, so the rising baseline is replaced by Python's rule: a fixed floor (90%) plus 90% of changed lines covered. Deleting covered code with its tests no longer forces new tests elsewhere.
