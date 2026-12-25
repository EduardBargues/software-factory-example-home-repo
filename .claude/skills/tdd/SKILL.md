---
name: tdd
description: Test-driven development. Use when the user wants to build features or fix bugs test-first, mentions "red-green-refactor", or wants integration tests.
---

# Test-Driven Development

TDD is the red → green loop. This skill is the reference that makes that loop produce tests worth keeping: what a good test is, where tests go, the anti-patterns, and the rules of the loop. Every section applies on every cycle: consult them before and during the loop, not after.

When exploring the codebase, read `GLOSSARY.md` (if it exists) so test names and interface vocabulary match the project's domain language, and respect ADRs in the area you're touching.

## What a good test is

Tests verify behavior through public interfaces, not implementation details. Code can change entirely; tests shouldn't. A good test reads like a specification: "user can checkout with valid cart" tells you exactly what capability exists, and it survives refactors because it doesn't care about internal structure.

See [tests.md](tests.md) for examples and [mocking.md](mocking.md) for mocking guidelines.

## Interfaces: where tests go

A test drives a module through its **interface**: everything a caller must know to use it. It observes behaviour there and never reaches inside. The **seam** is the place that interface lives.

**Test only through agreed interfaces.** Before writing any test, write down the interfaces under test and confirm them with the user. In an unattended run (the factory), take them from the ticket and the repo's existing tests instead: writing them down is the agreement. You can't test everything, so agreeing them up front is how testing effort lands on the critical paths and complex logic instead of every edge case.

- **The work creates or changes a module's interface, and no scenario list is agreed for it:** call the Skill tool with "module-interface-design". It ends with the types and the scenarios.
- **Only the module's shape is in question** (how deep it is, where the seam belongs, what the interface should expose): call the Skill tool with "codebase-design" for the vocabulary. It is a reference to consult, not a session to run.

For what to test and what to fake, the repo's coding standards and ADRs win over `codebase-design`: fake the technology, so our own adapters run for real.

**Scenarios marked as expected to fail** are the agreed list, waiting for code. Take one at a time: fill in its helpers, remove its marker, see it fail for the reason you expect, then write the code that passes it. When building shows a scenario is wrong or missing, change the list and say so in the PR.

## Anti-patterns

- **Implementation-coupled**: mocks internal collaborators, tests private methods, or verifies through a side channel (querying the database instead of using the interface). The tell: the test breaks when you refactor but behavior hasn't changed.
- **Tautological**: the assertion recomputes the expected value the way the code does (`expect(add(a, b)).toBe(a + b)`, a snapshot derived by hand the same way, a constant asserted equal to itself), so it passes by construction and can never disagree with the code. Expected values must come from an independent source of truth: a known-good literal, a worked example, the spec.
- **Mock drift**: a boundary mock returns, raises or writes something the real dependency never would, so the test passes against behaviour that doesn't exist. Take the mock's behaviour from an independent source of truth too: a recorded response, the dependency's docs or types, a contract test.
- **Horizontal slicing**: writing all tests first, then all implementation. Bulk tests verify _imagined_ behavior: you test the _shape_ of things rather than user-facing behavior, the tests go insensitive to real changes, and you commit to test structure before understanding the implementation. Work in **vertical slices** instead: one test → one implementation → repeat, each test a **tracer bullet** that responds to what the last cycle taught you.

## Rules of the loop

- **Red before green.** Write the failing test first, then only enough code to pass it. Don't anticipate future tests or add speculative features.
- **One slice at a time.** One interface, one test, one minimal implementation per cycle.
- **Refactoring is not part of the loop.** It belongs to the review stage (see the `code-review` skill), not the red → green implementation cycle.
