# Deep modules share no code

A **deep module** imports only its own files and third-party libraries: never another deep module, not even through its interface, and never code kept in common. What several of them need, each one writes for itself. This replaces ADR-0018's rule that an **adapter** several deep modules use is shared. The first shared adapter, retro's GitHub one, showed the cost: every module's needs meet in one file, its **fake** has to serve every module's tests, and a change made for one can break another. The owner prefers repeated code (DRY) to that coupling, so each module stays simple (KISS), is tested alone and changes at its own pace.

Every deep module, in both stacks, has the same shape:

- **One interface file.** It offers one operation per **use case**, hands each request to that use case's file, and holds no logic.
- **One file per use case**, in `use-cases/` (`use_cases/` in Python). A use case is one thing a caller can ask of the module: retro stages, checks a report, files it, or does the whole run locally. The whole run is a use case that calls the others in its module.
- **One file per technology**, in `adapters/`. An adapter does only what its own module needs, and never calls another adapter.
- **One DSL and its scenarios.** The DSL fakes the technologies' answers itself, and only the ones its scenarios need. There are no separate fake files to maintain.

A **composition root** is the only code that enters several deep modules. A value one module gets from another, such as the Claude settings, is passed in by the root.

## Considered options

- **Keep shared adapters** (ADR-0018). Rejected: see above. ADR-0018 feared that explore, implement and review would each repeat reading a ticket and editing its labels; that repetition is now accepted.
- **Give each module its own adapters, but keep sharing plain helpers** (report rules, error text, run summaries). Rejected: a change to a helper still reaches every module, and "is this a helper or an adapter?" would be argued each time.
- **Let a module call another through its interface.** Rejected: its scenarios would then run the other module's code and have to fake its technologies.
- **Share only the fakes.** Rejected: a shared fake couples the tests the way a shared adapter couples the code.

## Consequences

- A fix to repeated code has to be made in each copy. Nothing finds the others, so whoever fixes one searches for the rest.
- Copies that must agree on a security rule are the real risk: the protected paths, secret redaction and the check for leaked local paths. Each module that holds one has a scenario for it, and the protected paths are compared with the automated check that guards them, as today.
- What one module writes and another reads, such as a kept run's summary, is a file format. The reader checks it with its own types.
- The engine grows, and coverage counts every copy, so each one needs its module's scenarios.
- The engine's shared files stay until the modules that use them have migrated. New code follows this ADR now.
