# Design an Interface

A session that ends in a draft PR: types, and scenarios marked as expected to fail. Uses the vocabulary and testing rules in [SKILL.md](SKILL.md).

Design what the **consumer** (the code that calls the module) sees: what it asks for, what it passes and what feedback it gets. The scenarios you agree here are the tests.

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

With a person, show the final types and the scenario table, and continue once they confirm both.

Done when every scenario maps to one result, and every result has a scenario.

## 6. Open a draft PR

On a new branch, commit:

- the interface file with its types, and its operations declared but not implemented;
- one plain test per row of the scenario table, named after it and marked as expected to fail. It calls the real operation and checks the row's feedback.

In the engine, declare each missing piece on one line, so the coverage baseline holds:

```ts
const notImplemented = (): never => fail("not implemented");

export const checkReport: (output: string) => CheckedReport = notImplemented;
```

The marker keeps the commit hook green now, and turns the test red once the code works, until someone removes it:

```ts
test("a report with no proposals is valid", { expectFailure: /not implemented/ }, (t) => {
```

```python
@pytest.mark.xfail(strict=True, raises=NotImplementedError)
def test_report_with_no_proposals_is_valid() -> None:
```

Put the "when / feedback" table in the PR body: it is what the owner approves, together with the types, so they don't have to read test code.

`main` only gets working code, so the PR waits while any marker is left. How the code gets there depends on size:

- **One PR's worth of work**: the PR stays a **draft**, and the implementation continues on this branch with the `tdd` skill. An implement run that designed the interface alone does this in the same run.
- **One ticket's worth, as a PR stack** (the "pr" skill decides): this PR holds only the interface and its scenarios. It is ready for review with its markers on, and merges together with the PR above, which implements it and removes them.
- **More than one ticket**: the draft is only the agreed design. Split the work into tickets, each carrying its own types and scenarios, and each merged as its own small, working PR. Close the draft once every scenario has moved to a ticket.

Under the PR's Merge Danger, the door follows from the interface:

- **A deep module's interface, created or changed**: a **one-way door**, because later code builds on it. The PR adds or edits the scenarios that back it.
- **Any other interface**: a two-way door, unless it breaks a consumer outside the repo. List it under `## Interface choices`.

Done when the PR is open and the ticket links to it.
