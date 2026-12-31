---
name: tdd
description: Test-driven development. Use when the user wants to build features or fix bugs test-first, mentions "red-green-refactor", or wants integration tests.
---

# Test-Driven Development

TDD is the red → green loop. This skill is the reference that makes that loop produce tests worth keeping: what a good test is, where tests go, the anti-patterns, the rules of the loop, and how to grade the tests once the loop is over. Every section but the last applies on every cycle: consult them before and during the loop, not after.

When exploring the codebase, read `GLOSSARY.md` (if it exists) so test names and interface vocabulary match the project's domain language, and respect ADRs in the area you're touching.

## What a good test is

Tests verify behavior through public interfaces, not implementation details. Code can change entirely; tests shouldn't. A good test reads like a specification: "user can checkout with valid cart" tells you exactly what capability exists, and it survives refactors because it doesn't care about internal structure.

A good test fails when the behaviour breaks. Coverage shows which code ran; the **mutation score** shows whether the tests would notice a bug.

How a test is written is free: any name, any assertion style, helpers or none. Two rules hold: it drives the code through an **interface**, and it fakes only the technologies the code uses.

See [tests.md](tests.md) for examples and [mocking.md](mocking.md) before writing a fake.

## Interfaces: where tests go

A test drives a module through its **interface**: everything a caller must know to use it. It observes behaviour there and never reaches inside. The **seam** is the place that interface lives.

**Test only through agreed interfaces.** Before writing any test, write down the interfaces under test and confirm them with the user. In an unattended run (the factory), take them from the ticket and the repo's existing tests instead: writing them down is the agreement. You can't test everything, so agreeing them up front is how testing effort lands on the critical paths and complex logic instead of every edge case.

- **The work creates or changes a module's interface, and no scenario list is agreed for it:** call the Skill tool with "codebase-design" and follow its DESIGN-AN-INTERFACE.md. It ends with an approved design, built here and committed as its step 8 says.
- **Only the module's shape is in question** (how deep it is, where the seam belongs, what the interface should expose): call the Skill tool with "codebase-design" and consult its vocabulary.

**An approved "when / feedback" table** is the list of tests to write, one per row. Take one row at a time: write its test, see it fail for the reason you expect, then write the code that passes it. When building shows a row is wrong or missing, the approval no longer covers it: ask again. In an older design the rows are tests already marked as expected to fail; remove one marker at a time.

## Anti-patterns

- **Implementation-coupled**: mocks internal collaborators, tests private methods, or verifies through a side channel (querying the database instead of using the interface). The tell: the test breaks when you refactor but behavior hasn't changed.
- **Tautological**: the assertion recomputes the expected value the way the code does (`expect(add(a, b)).toBe(a + b)`, a snapshot derived by hand the same way, a constant asserted equal to itself), so it passes by construction and can never disagree with the code. Expected values must come from an independent source of truth: a known-good literal, a worked example, the spec.
- **Fake drift**: a fake returns, raises or writes something the real dependency never would, so the test passes against behaviour that doesn't exist. Take the fake's behaviour from an independent source of truth too: a recorded response, the dependency's docs or types, a contract test.
- **Deaf fake**: a fake that gives the same answer whatever it is asked, so the code can ask for the wrong issue, repo or path and the test still passes. A fake answers from its inputs, and fails on a request it doesn't know.
- **Horizontal slicing**: writing all tests first, then all implementation. Bulk tests verify _imagined_ behavior: you test the _shape_ of things rather than user-facing behavior, the tests go insensitive to real changes, and you commit to test structure before understanding the implementation. Work in **vertical slices** instead: one test → one implementation → repeat, each test a **tracer bullet** that responds to what the last cycle taught you.

## Rules of the loop

- **Red before green.** Write the failing test first, then only enough code to pass it. Don't anticipate future tests or add speculative features.
- **One slice at a time.** One interface, one test, one minimal implementation per cycle.
- **Refactoring is not part of the loop.** It belongs to the review stage (see the `code-review` skill), not the red → green implementation cycle.

## Grading the tests

When a change touches Python code or the TypeScript engine (the hub's `sandcastle/`), `uv run mutation-run` deliberately breaks each changed line and lists every **surviving mutant**: a breakage no test noticed. It works on a copy of the repo. Run it in the background until it finishes, then sort every survivor:

- **A real gap**: behaviour a caller relies on could break unnoticed. Add a scenario through the interface. To see it red, apply the survivor's diff to the code, run the scenario, then undo the diff. If the scenario shows the code itself is wrong, fix the code.
- **Noise**: a reworded message, a change no caller could observe, or engine code marked "no test runs this" that a test does check through a child process. Leave it and note the reason in one line. A test written only to raise the score is worse than the survivor. When the line stays noise whatever later PRs change around it, mark it instead, so it stops coming back: `// Stryker disable next-line <mutators>: <reason>` on the line above in the engine, `# pragma: no mutate` at the end of the line in Python. The comment check allows only these forms.

The score never blocks, but a PR can't merge while a survivor on a changed line has neither a test nor a reason in its body (the `pr` skill gives the format). When the command is missing or fails, carry on and report that it was skipped and why. "Nothing to grade" is an answer, not a failure.
