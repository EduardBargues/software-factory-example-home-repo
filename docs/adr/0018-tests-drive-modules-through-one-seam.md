# Tests drive each deep module only through its interface

Every test in the factory, Python or TypeScript, is a **scenario** that drives one **deep module** through its single **interface**: given preconditions, when an external action through that interface, then assertions on the recorded **world** or **state**. Files that share a scope, or depend on each other for it, form one deep module, and deep modules share no code (ADR-0023). The tests treat the factory as a black box: nothing behind an interface is tested on its own. Scripts and CLIs are thin **composition roots** that wire real dependencies into the interface, so a deep module reached both locally and from a cloud workflow (retro: `run-retro.ts` and `retro-report-cli.ts`) is tested once. Only external dependencies (`gh`, the `claude` CLI, `git`, the SDK) are faked, never our own code. Every deep module is a named folder, and its interface is always the file `interface.ts` (engine) or `interface.py` (Python), which holds no logic and only hands over to at least one file behind it. So a deep module has at least two files, however small: every one has the same shape, and an agent never has to decide where the logic or the entry point goes. The aim is a test suite a human can read as the factory's behaviour, in glossary words.

Behind its interface, a deep module holds its **use cases**, one file each, and rules (plain logic that touches no technology). Each factory task (explore, implement, review, retro) is one deep module. A local run is a use case that chains the others in one process; in the cloud the GitHub workflow runs the agent itself, so the interface also offers the use cases it calls. The engine has three composition roots: `onboard.ts` (which every child repo's seed calls), `local.ts` (runs a whole task) and `cloud.ts` (runs one of its use cases). A use case reaches each technology only through an **adapter**, one per technology, typed in and out. Every adapter lives in the deep module that uses it (ADR-0023). Adapters have no tests of their own: scenarios fake the technology itself (GitHub's HTTP answers, the `claude` CLI), so every adapter runs for real. The GitHub adapter uses Octokit (`@octokit/rest`), GitHub's typed client, instead of the `gh` CLI.

> **Update:** ADR-0023 "Deep modules share no code" replaces three parts of this decision: shared adapters, one use case per deep module, and steps as a separate notion. The text above is up to date; the options below are as first considered.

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
- **A use case per step.** Rejected at first: a local run would be a use case that calls other use cases. Adopted by ADR-0023.
- **Every deep module has its own adapter for each technology.** Rejected: explore, implement and review would each repeat reading a ticket and editing its labels. Adopted by ADR-0023, which accepts that repetition.
- **Exactly one test file per deep module.** Rejected: several named files, or a `tests/` subfolder, read better for a large one.
- **Enforce outside-vs-inside assertions mechanically.** Rejected for now: kept as a convention (a `then` reads either the world or the state) until it proves it drifts.

## Consequences

- Deleting helper tests can lose coverage, so a coverage baseline that only rises lands before the first migration, and unmigrated test files sit on a ratchet list that only shrinks.
- Composition roots are excluded from coverage, as Python's `__main__` already is.
