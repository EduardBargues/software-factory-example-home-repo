# Design an Interface

A session that ends in an approved design (the interface's types, a table of its fields and a table of its scenarios), then in its commit. Uses the vocabulary and testing rules in [SKILL.md](SKILL.md).

Design what the **consumer** (the code that calls the module) sees: what it asks for, what it passes and what feedback it gets. The scenarios you agree here become the tests.

The interface hides the technical details: authentication, retries, timeouts, the order of the calls. A consumer learns **that** something failed and what to do about it; **how** the module copes stays inside.

The steps are the same with a person or alone; who answers differs:

- **With a person**: call the Skill tool with "grilling" and use its format. Look up every fact yourself and bring only the decisions.
- **Alone** (a factory run): answer from the ticket, the docs and the code. Where they don't settle a question, choose the strictest answer, usually to refuse, and list the choice under `## Interface choices` in the PR body.

## 1. State what it does

Read `GLOSSARY.md`, the ADRs and coding standards for the area, the ticket, and the code of every current consumer.

Say in one sentence what the module, or the new use case in it, does for its consumer. Offer one operation per use case. Split it into steps only when a consumer has to act between them.

Done when one sentence covers every current consumer.

## 2. List the inputs

List what the consumer passes on each call, and give each input the narrowest type that fits. Ask of each one, and write down the feedback for every "no":

- Is it mandatory? Can it be empty?
- What if it names something that doesn't exist?
- What if it is outside the set the module supports?
- What if it exists, but in a state the module can't work with?

*Explore takes a ticket. It is mandatory, so the type has no empty value. A ticket in an unsupported repo gets the list of supported repos back.*

Done when every input has a type and an answer to each question.

## 3. List the dependencies

List what the module needs besides its inputs: technologies (GitHub, Claude, the clock) and configuration. They are passed in ready to use, so credentials never appear in the interface.

Done when everything the module reads or changes outside itself is an input or a dependency.

## 4. Brainstorm the scenarios

List each scenario with the feedback the consumer gets, as a "when / feedback" table: the ordinary paths first, then the answers from step 2, then one failure per dependency.

**Fail fast**: when a dependency fails, the module stops and reports it, so the consumer can run it again or fix the cause. It never carries on with a guess.

Beyond that, assume here that dependencies work. Countermeasures for known failures (a retry, a timeout, a repeated write) belong to the implementation, each with its own scenario.

Done when every ordinary path, every "no" from step 2 and every dependency has a scenario.

## 5. Shape the output

Derive the output type from the scenarios:

- Scenarios share a result when the consumer reacts the same way to them.
- Each result carries only the data its feedback needs, typed rather than as text to parse. When a dependency fails, that includes its own error.

*Explore ends as `explored` (carry on), `refused` (someone must fix something first) or `failed` (running it again may help).*

Done when every scenario maps to one result, and every result has a scenario.

## 6. Name and explain every field

The human judges the types by their names and the field table, so both have to say what each field is **for**.

**Names**: say what the value is, without its type or its parent. A longer name is fine, as long as it isn't a sentence.

- Good: `localRunsFolder`, `missingRuns`
- Bad: `logsDir` (which logs?), `missing` (missing what?), `runsArray` (repeats its type), `run.runStatus` (repeats its parent)

**The field table**: one row per field of the inputs, the dependencies and the outputs, nested fields included. The example is a situation in which the field matters, not only a sample value:

| Field | What it is for | Example |
|---|---|---|
| `localRunsFolder` | Where a developer's machine keeps its runs, so that retro can include them | Ada ran explore on her laptop. Retro finds that run here and stages it with the cloud ones |
| `missingRuns[].reason` | Why a task has no run to read, so that nobody takes a gap for "nothing happened" | The PR closed before its review finished, so review is listed as `still-running` |

The table lives in what the human is shown and in the ticket. The code gets the names only, with no comments (ADR-0011).

Done when every field in the types has a row, and no name leaves the reader asking "which?" or "of what?".

## 7. Get it approved

Creating or changing a **deep module**'s interface is a **one-way door**, because later code builds on it: a human approves it before it is built. They approve the types, the field table and the "when / feedback" table, and nothing else. They don't review the tests, the code or the PR.

- **With a person**: call the Skill tool with "show-me" and follow its "Approving a one-way door", which shows why the change is worth making, its data flow, files and calls before the types and the tables. Ask for a yes, a no or feedback. After feedback, show what changed and ask again.
- **Alone**: when the ticket records the design as approved, build that one. Otherwise the design is not approved: say so in the PR body, which then waits for a human.

Record an approved design in the ticket, with its types, both tables and the three views in their GitHub form (the `show-me` skill's "Showing an interface or a plan"), so that a later run builds the same thing. Put it between `<!-- one-way-door:approved -->` and `<!-- /one-way-door:approved -->`, under `## Approved design: <door>`, with who approved it and when, as grill-bot does: explore passes the door only then. When it is too big for one PR, the ticket still holds all of it and ships it as several PRs (ADR-0026).

Any other interface is a two-way door, unless it breaks a consumer outside the repo. It needs no approval: list your choices under `## Interface choices` in the PR body.

Done when the design is approved and recorded in the ticket, or marked as not approved.

## 8. Commit it

Build an approved design with the `tdd` skill, one test per row of the "when / feedback" table. A run that also builds the interface commits it together with its implementation.

A **skeleton** (ADR-0026) answers every call with "not built yet", and its tests check that answer. In Python, `del` each parameter before raising, or the dead-code check (vulture) blocks the commit with an unused variable:

```python
def open_session(thread: SlackThread) -> OpenedSession:
    del thread
    raise NotImplementedError("not built yet")
```

The fields of a new output type need a reader too: a test that builds the type and checks each field.

Done when the interface is committed with its implementation, or as a skeleton that passes every automated check.
