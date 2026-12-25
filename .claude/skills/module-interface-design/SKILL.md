---
name: module-interface-design
description: Design a code module's interface by hunting its edge cases, ending in types and scenarios. Use when creating a module, changing what a module's interface accepts, returns or guarantees, or testing a module that has no agreed scenario list.
---

# Module Interface Design

A module's **interface** is everything a caller must know to use it: the types, but also what can go wrong and what is guaranteed. Hunt the edge cases until the interface is **bulletproof**: every situation a caller can meet has a type, a result or a guarantee. The scenarios follow from the interface, and the implementation follows from the scenarios.

The questions are the same with a person or alone; who answers differs:

- **With a person**: call the Skill tool with "grilling" and use its format. Look up every fact yourself and bring only the decisions. Settle one step before opening the next.
- **Alone** (a factory run): answer from the ticket, the docs and the code. Where they don't settle a question, choose the strictest answer, usually to refuse, and list the choice under `## Interface choices` in the PR body.

## 1. Agree the shape

Read `GLOSSARY.md`, the ADRs and coding standards for the area, the ticket, and the code of every current caller. Call the Skill tool with "codebase-design" for the vocabulary, then settle:

- the **steps** the interface offers, and who calls each one;
- the technologies behind it (GitHub, Claude, git, the file system).

Done when every operation has a caller and every caller is served.

## 2. Question each step

Take the steps in the order a caller runs them. For each, list its inputs: what the caller passes, **and what each technology can answer**. Put all 12 questions to them:

| About | Question |
|---|---|
| **What comes in** | 1. What kinds of input exist, and which does this step take? |
| | 2. Is the input in a state that makes sense? |
| | 3. Can its identity be ambiguous? |
| | 4. Can two inputs conflict? |
| | 5. Can it contain duplicates? |
| **What a technology answers** | 6. Did it say "none", or not answer? |
| | 7. Is something still in progress? |
| | 8. Can the answer be readable but invalid? |
| | 9. Can it point somewhere it shouldn't? |
| **What the step changes outside** | 10. What exists if it stops half-way? |
| | 11. It timed out: did it happen anyway? |
| | 12. What if it runs twice? |

Each answer must land in the interface as one of:

- **a type**: narrowed until the value that makes no sense can't be written. *A credential is a token or a key, never both.*
- **a result**: a named outcome the caller handles. *`partly-filed` lists what was already posted.*
- **a guarantee**: a promise the caller relies on. *A second post for the same PR is refused.*

Drop a question for a step when its answer changes none of the three. Give failures one shared result when the caller does the same thing about them. Refuse bad data where outside data enters; past that point the types rule it out.

Done when all 12 questions have been put to every step, and each has landed in the interface or been dropped.

## 3. List the scenarios

Write one scenario for each ordinary path, each result and each guarantee, rather than one per combination of values. A scenario treats the module as a **black box**: it runs the whole use case or one step through the interface and fakes only the technologies.

With a person, show the final types and the scenario list, and continue once they confirm both.

Done when every result and every guarantee has a scenario.

## 4. Open a draft PR

On a new branch, commit:

- the interface file with its types, and its operations declared but not implemented;
- every scenario, written out in given/when/then and marked as expected to fail;
- the helpers those scenarios name: `when` calls the real operation, `given` and `then` are declared but not implemented.

In the engine, declare each missing piece on one line, so the coverage baseline holds:

```ts
const notImplemented = (): never => fail("not implemented");

export const checkReport: (output: string) => CheckedReport = notImplemented;
```

The marker keeps the commit hook green now, and turns the test red once the code works, until someone removes it:

```ts
test("when a report has no proposals, it is valid", { expectFailure: /not implemented/ }, (t) => {
```

```python
@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_when_a_report_has_no_proposals(scenario: Scenario) -> None:
```

The PR stays a **draft** while any marker is left, so `main` only gets working code. How it gets there depends on size:

- **One PR's worth of work**: the implementation continues on this branch with the `tdd` skill. An implement run that designed the interface alone does this in the same run.
- **More than that**: the draft is only the agreed design. Split the work into tickets, each carrying its own types and scenarios, and each merged as its own small, working PR. Close the draft once every scenario has moved to a ticket.

A PR that creates a new interface is a **one-way door**: say so under its Merge Danger, because later code builds on it.

Done when the draft PR is open and the ticket links to it.
