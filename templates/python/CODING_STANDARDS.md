# Coding standards

Conventions the factory enforces — some as automated **checks**, the rest by the **review**
brake (for what no check can express). Grown and pruned via `/retro`.

## Architecture — ports & adapters

- **One technology per adapter.** Technology-specific code (an HTTP client, a cloud SDK, a CLI) lives in its own `src/<pkg>/adapters/<tech>.py` and speaks only that technology. *(Where adapters exist, enforce independence + inward imports with import-linter.)*
- **Adapters are pure functions over primitives** — a client/token + plain values in, plain values out; no injected callables or ports, no held state, no side effect beyond the one vendor call.
- **The domain orchestrates; the entry point wires.** Cross-adapter logic lives in a use-case; the entry point owns the I/O wiring. The domain reaches a vendor only *through* an adapter, never a vendor SDK directly for behaviour. Prefer a maintained library over a CLI subprocess unless the adapter records why.

## Architecture — modules & seams

- **Each module is a named folder whose seam file is `seam.py`, and code outside the module imports only that file.** This holds for production code and tests alike. It holds no logic beyond handing over to the files behind it.
- **A module has at least two files**: `seam.py` and at least one file behind it with the logic, however small the module. Every module has the same shape, so an agent never has to decide where the logic or the entry point goes.
- **Keep the seam small.** It exposes only the operations callers outside the module use, plus the types they need. Each operation is a complete step a caller would name (stage, post), never a helper exposed for a test. Judge what it exposes, not its line count.
- **A composition root enters a module through its seam file**, and only wires real dependencies into it.
- **Shared code belongs to no module.** Code several modules use has no seam file, and any module may import it.

*(Enforced by review, the `seam.py` name and the two-file minimum included, until an automated check covers production imports; `check-test-conventions` covers tests once seams are declared.)*

A structural violation of either architecture section is a **blocking** review finding, not a deferrable nicety.

## Domain modeling

- **Code vocabulary matches [`GLOSSARY.md`](GLOSSARY.md).** One name per concept — no synonyms; coin or rename a term in both places together.
- **Model a real-world link as one cohesive type.** A thing that joins several systems is one dataclass holding all its parts, not a dict keyed by one part with the rest scattered.

## Testing

- **The test DSL speaks the domain** — the `given`/`when`/`then` helpers in [`tests/dsl.py`](tests/dsl.py) read in [`GLOSSARY.md`](GLOSSARY.md) vocabulary, conjugated by role: **given** future, **when** present, **then** past. *(The mechanical rules — `test_when_` naming, given/when/then usage, assert-only-via-`then`, no `_`-prefixed package imports in `tests/`, mocks via pytest-mock — are enforced by the hub's `check-test-conventions` Shared check and ruff.)*
- **Tests import the package only through its declared seams** — declare each seam (a package module tests may use, submodules included) in `pyproject.toml`: `[tool.check-test-conventions]`, `seams = ["<pkg>.<module>"]`. *(Enforced by `check-test-conventions` once at least one seam is declared.)*
- **Tests are domain scenarios** — assert what the system *does*. Never test an internal helper in isolation, and put conditions that always co-occur under a single `given`.
- **Mock the dependency, not our own code** *(hard factory rule)* — mock only the **external dependencies** our code calls (the SDK, subprocess, HTTP client), **never our own adapter functions**. The adapters then run for real and are covered **indirectly** by the scenarios; there are **no dedicated adapter tests**. Mocking an adapter function hides its bugs and leaves it uncovered. Coverage omits only the composition root (`__main__`), never the adapters. **A mock behaves like the real dependency**: take what it returns, raises or writes from a recorded response or the dependency's docs or types; a mock that drifts from them passes against behaviour that doesn't exist.
