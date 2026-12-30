# The engine is one app with independent use cases

The engine in `sandcastle/` is one **deep module**: one app with several **use cases** (explore, implement, review, retro and so on), not one deep module per use case. The principle behind it is that coding and testing are as simple as possible. When independence and not repeating code pull apart, independence wins.

```
sandcastle/
├ interface.ts                     one operation per use case and per step the cloud calls, no logic
├ onboard.ts, local.ts, cloud.ts   the composition roots
├ use-cases/<use case>/            the use case, its steps, and everything else only it needs
├ adapters/<technology>.ts         one per technology, or a folder when one file gets too large
├ common/                          only what every use case needs
└ tests/
  ├ <use case>/                    its scenarios, and a DSL if they use one
  └ fakes/<technology>.ts          one fake per technology
```

- **Use cases never import each other.** Changing one can't touch another's code.
- **Code lives in the use case that needs it.** When some use cases need the same code, each has its own copy. Only what every use case needs goes in `common/`, configuration included.
- **Adapters are the exception, and stay thin.** Use cases share them. They take and return typed values, make no decisions, and never import each other.
- **Tests run the app, not its parts.** Each scenario enters through the interface and fakes only the technologies, so the shared adapters run for real.

> **Update (2026-12-30):** local setup keeps its own `local-setup/interface.ts`, which the engine's interface also offers. `onboard.ts` can't enter through the engine's interface: that one loads installed packages, and local setup is what installs them.

This applies to the home repo only. Each child repo decides how to structure its own code; the home repo gives it the tools and workflows to enforce that choice.

## Considered options

- **One deep module per use case, with shared adapters** (ADR-0018 as first written). Rejected: every use case needs its own interface file and has to follow rules about what lies between modules.
- **One deep module per use case, sharing nothing.** Rejected: each would have its own GitHub adapter and its own fake GitHub, which is more to write, not less.
- **A common folder for whatever two use cases need.** Rejected: it grows into a place everything depends on, and use cases stop being independent.
- **One DSL for the whole app**, as grill-bot has. Rejected: grill-bot's is already over 500 lines for three use cases, and the engine has eight.

## Consequences

- A fix to repeated code has to be made in each copy, and nothing finds the others. The check that keeps local paths out of published reports is the one to watch: five use cases need it, so each has a scenario for it.
- A change to an adapter can break another use case. All scenarios run together, so the ones that cover it fail before the merge.
- What one use case writes and another reads, such as a kept run's summary, is a file format. The reader checks it with its own types.
- The engine moves to this layout one use case at a time.
