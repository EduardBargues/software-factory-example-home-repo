# Tests drive each module only through its single seam

Every test in the factory, Python or TypeScript, is a **scenario** that drives one **module** through its single **seam**: given preconditions, when an external action through the seam, then assertions on the recorded **world** or **state**. Files that share a scope, or depend on each other for it, form one module; code several modules use belongs to none and has no tests of its own. Scripts and CLIs are thin **composition roots** that wire real dependencies into the seam, so a module reached both locally and from a cloud workflow (retro: `run-retro.ts` and `retro-report-cli.ts`) is tested once. Only external dependencies (`gh`, the `claude` CLI, `git`, the SDK) are faked, never our own code. Every module is a named folder, and its seam is always the file `seam.ts` (engine) or `seam.py` (Python), which holds no logic and only hands over to at least one file behind it. So a module has at least two files, however small: every module has the same shape, and an agent never has to decide where the logic or the entry point goes. The aim is a test suite a human can read as the factory's behaviour, in glossary words.

Behind its seam, a module is made of **use cases** and rules (plain logic that touches no technology). A use case reaches each technology only through an **adapter**, one per technology, typed in and out. An adapter several modules use is shared code; one that a single module uses lives in that module. Adapters have no tests of their own: scenarios fake the technology itself (the raw `gh`), so every adapter runs for real. Grill-bot already splits its code this way.

## Considered options

- **Keep testing helpers one by one.** Rejected: 145 engine tests nobody can follow, coupled to internals, and each refactor rewrites them.
- **One seam per caller** (a local and a cloud entry point per module). Rejected: every scenario would be written twice.
- **Each repo declares its seam files in a setting.** Rejected: a list to maintain or forget, where a fixed name lets a person or a check find the seam from the folder alone.
- **Let a small module be a single seam file.** Rejected: the seam would hold logic in some modules and not in others.
- **A GitHub module with its own seam and tests.** Rejected: with the raw `gh` faked, it would add a seam and a second set of scenarios for code the modules' scenarios already run.
- **Fake the adapter instead of the technology.** Rejected: the fake can drift from the real adapter, and a bug in the adapter passes every module's tests.
- **Every module has its own adapter for each technology.** Rejected: explore, implement and review would each repeat reading a ticket and editing its labels.
- **Exactly one test file per module.** Rejected: several named files, or a `tests/` subfolder, read better for a large module.
- **Enforce outside-vs-inside assertions mechanically.** Rejected for now: kept as a convention (a `then` reads either the world or the state) until it proves it drifts.

## Consequences

- Deleting helper tests can lose coverage, so a coverage baseline that only rises lands before the first migration, and unmigrated test files sit on a ratchet list that only shrinks.
- Composition roots are excluded from coverage, as Python's `__main__` already is.
