# Coding standards

Conventions the factory enforces — some as automated **checks**, the rest by the **review**
brake (for what no check can express). Grown and pruned via `/retro`.

## Architecture — ports & adapters

- **One technology per adapter.** Technology-specific code (an HTTP client, a cloud SDK, a CLI) lives in its own `adapters/<tech>.py` inside the deep module that uses it, holds only what that module needs, and speaks only that technology. *(Where adapters exist, enforce independence + inward imports with import-linter.)*
- **Adapters are pure functions over primitives** — a client/token + plain values in, plain values out; no injected callables or ports, no held state, no side effect beyond the one vendor call.
- **The domain orchestrates; the entry point wires.** Cross-adapter logic lives in a use case, one file each in the deep module's `use_cases/`; the entry point owns the I/O wiring. The domain reaches a vendor only *through* an adapter, never a vendor SDK directly for behaviour. Prefer a maintained library over a CLI subprocess unless the adapter records why.

## Architecture — deep modules & interfaces

- **A deep module is the set of files with one scope**, with a lot of behaviour behind a small interface, assessable independently of the rest of the codebase. Files that share a scope, or depend on each other for it, belong to the same one.
- **Each deep module is a named folder whose interface is the file `interface.py`, and code outside it imports only that file.** This holds for production code and tests alike. It holds no logic beyond handing over to the files behind it.
- **A deep module has at least two files**: `interface.py` and at least one file behind it with the logic, however small. Every deep module has the same shape, so an agent never has to decide where the logic or the entry point goes.
- **Keep the interface small.** The interface file exposes only the operations outside callers use, plus the types they need. Each operation is a complete use case a caller would name (stage, post), never a helper exposed for a test. Judge what it exposes, not its line count.
- **Operations take typed requests**, never raw arguments (`argv`, unparsed text, loose strings).
- **Parsing is its own operation, and it can refuse.** An input that makes no sense is refused there, never passed on.
- **Dependency types are exported, and name only what the operation uses.**
- **Scenarios come from the interface**: a value that makes no sense is a typing problem, not one more scenario.
- **A composition root** (a script, a CLI, `__main__`) **enters a deep module through its interface file**, and only wires real dependencies into it.
- **Deep modules share no code.** Each imports only its own files and third-party libraries, never another deep module, and repeats what it needs. Only a composition root enters several, and it passes in any value one gets from another.
- **The interface file offers one operation per use case** and hands each request to that use case's file. A use case may call others in its own module.

*(Enforced by review, the `interface.py` name and the two-file minimum included, until an automated check covers production imports; `check-test-conventions` covers tests once interface files are declared.)*

A structural violation of either architecture section is a **blocking** review finding, not a deferrable nicety.

## Domain modeling

- **Code vocabulary matches [`GLOSSARY.md`](GLOSSARY.md).** One name per concept — no synonyms; coin or rename a term in both places together.
- **Model a real-world link as one cohesive type.** A thing that joins several systems is one dataclass holding all its parts, not a dict keyed by one part with the rest scattered.

## Testing

- **Tests are grouped by deep module** — each one's scenarios and DSL live in `tests/<module>/`: the DSL in `dsl.py`, the scenarios in one or more files named for what they cover. The DSL holds the module's own mocks and fakes; deep modules share no test code either.
- **A scenario drives one deep module through its interface** — **given** preconditions inside the system, **when** an external action through that interface, **then** assertions. **when → then** may repeat to assert an intermediate state.
- **Each `then` reads the world or the state, never both** — the **world** is everything that went outside (vendor calls, messages, stdout, exit code); the **state** is what the system stored.
- **The test DSL speaks the domain** — the `given`/`when`/`then` helpers in the deep module's `dsl.py` read in [`GLOSSARY.md`](GLOSSARY.md) vocabulary. *(The mechanical rules — `test_when_` naming, given/when/then usage, assert-only-via-`then`, no `_`-prefixed package imports in `tests/`, mocks via pytest-mock — are enforced by the hub's `check-test-conventions` Shared check and ruff.)*
- **Tests import the package only through its declared interfaces** — declare each deep module's interface file in `pyproject.toml`: `[tool.check-test-conventions]`, `seams = ["<pkg>.<module>.interface"]`. *(Enforced by `check-test-conventions` once at least one is declared.)*
- **Tests are domain scenarios** — assert what the system *does*. Never test an internal helper in isolation, and put conditions that always co-occur under a single `given`.
- **Mock the dependency, not our own code** *(hard factory rule)* — mock only the **external dependencies** our code calls (the SDK, subprocess, HTTP client), **never our own adapter functions**. The adapters then run for real and are covered **indirectly** by the scenarios; there are **no dedicated adapter tests**. Mocking an adapter function hides its bugs and leaves it uncovered. Coverage omits only composition roots, never the adapters. **A mock behaves like the real dependency**: take what it returns, raises or writes from a recorded response or the dependency's docs or types; a mock that drifts from them passes against behaviour that doesn't exist.
