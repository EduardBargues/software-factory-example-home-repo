# Tests drive each module only through its single seam

Every test in the factory, Python or TypeScript, is a **scenario** that drives one **module** through its single **seam**: given preconditions, when an external action through the seam, then assertions on the recorded **world** or **state**. Files that share a scope, or depend on each other for it, form one module; code several modules use belongs to none and has no tests of its own. Scripts and CLIs are thin **composition roots** that wire real dependencies into the seam, so a module reached both locally and from a cloud workflow (retro: `run-retro.ts` and `retro-report-cli.ts`) is tested once. Only external dependencies (`gh`, the `claude` CLI, `git`, the SDK) are faked, never our own code. Every module is a named folder, and its seam is always the file `seam.ts` (engine) or `seam.py` (Python), which holds no logic and only hands over to at least one file behind it. So a module has at least two files, however small: every module has the same shape, and an agent never has to decide where the logic or the entry point goes. The aim is a test suite a human can read as the factory's behaviour, in glossary words.

Behind its seam, a module holds one **use case**, its **steps**, and rules (plain logic that touches no technology). Each factory task (explore, implement, review, retro) is one use case. A local run chains its steps in one process; in the cloud the GitHub workflow runs the agent itself, so the seam also offers the steps it calls. The engine has three composition roots: `onboard.ts` (which every child repo's seed calls), `local.ts` (runs a whole use case) and `cloud.ts` (runs one step). A use case reaches each technology only through an **adapter**, one per technology, typed in and out. An adapter several modules use is shared code; one that a single module uses lives in that module. Adapters have no tests of their own: scenarios fake the technology itself (GitHub's HTTP answers, the `claude` CLI), so every adapter runs for real. The GitHub adapter uses Octokit (`@octokit/rest`), GitHub's typed client, instead of the `gh` CLI. Grill-bot already splits its code this way.

## Considered options

- **Keep testing helpers one by one.** Rejected: 145 engine tests nobody can follow, coupled to internals, and each refactor rewrites them.
- **One seam per caller** (a local and a cloud entry point per module). Rejected: every scenario would be written twice.
- **Each repo declares its seam files in a setting.** Rejected: a list to maintain or forget, where a fixed name lets a person or a check find the seam from the folder alone.
- **Let a small module be a single seam file.** Rejected: the seam would hold logic in some modules and not in others.
- **A GitHub module with its own seam and tests.** Rejected: with GitHub's HTTP answers faked, it would add a seam and a second set of scenarios for code the modules' scenarios already run.
- **Fake the adapter instead of the technology.** Rejected: the fake can drift from the real adapter, and a bug in the adapter passes every module's tests.
- **Keep the `gh` CLI behind the adapter.** Rejected: its answers are untyped text. `gh` stays for logging in, for the token (`gh auth token`) and, at first, for downloading artifacts, which it unpacks.
- **Octokit's retry plugin.** Rejected: it also retries a create after a 502, which can file an issue twice. The engine keeps its own rule.
- **A use case per step.** Rejected: a local run would be a use case that calls other use cases.
- **Every module has its own adapter for each technology.** Rejected: explore, implement and review would each repeat reading a ticket and editing its labels.
- **Exactly one test file per module.** Rejected: several named files, or a `tests/` subfolder, read better for a large module.
- **Enforce outside-vs-inside assertions mechanically.** Rejected for now: kept as a convention (a `then` reads either the world or the state) until it proves it drifts.

## Consequences

- Deleting helper tests can lose coverage, so a coverage baseline that only rises lands before the first migration, and unmigrated test files sit on a ratchet list that only shrinks.
- Composition roots are excluded from coverage, as Python's `__main__` already is.
