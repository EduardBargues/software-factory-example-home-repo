---
name: grilling
description: Grill the user relentlessly about a plan, decision, or idea. Use when the user wants to stress-test their thinking, or uses any 'grill' trigger phrases.
---

**Before the first round**, call the Skill tool with "domain-modeling" and follow it throughout: a grilling is where fuzzy vocabulary surfaces.

Interview the user relentlessly until you reach a shared understanding. Map this as a **design tree**: every decision branches into the decisions that hang off it.

Work the tree in **rounds**. The **frontier** is every decision whose prerequisites are already settled: the questions you can ask _now_ without guessing at answers you haven't heard yet. Ask the whole frontier in one round: number each question and give your recommended answer. Then wait for the user's answers before the next round.

Format a round like so:

```
❓ **Q1** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

*Example* (<the real file, ticket or PR it comes from>): <one concrete situation, then how each option plays out in it>

<`diff` of that file under your recommended answer, when the answer changes code>

➡️ <your recommended answer>

---

❓ **Q2** - **<question title>**: <question body, might be multiple paragraphs, including multiple choices>

*Example* (<the real file, ticket or PR it comes from>): <one concrete situation, then how each option plays out in it>

<`diff` of that file under your recommended answer, when the answer changes code>

➡️ <your recommended answer>
```

Word each question so "yes" accepts your recommended answer.

**Silence is agreement.** When the user's reply answers some of a round's questions, every question they don't mention is settled as your recommended answer. Don't re-ask it or ask for confirmation. Two exceptions stay open for the next round:

- A question whose recommendation is undercut by another answer in the same reply: re-ask it with an updated recommendation.
- The whole round, when the reply answers none of it (a clarifying question, a change of topic).

Every question carries an **example**, however simple the question:

- **One situation, every option.** Play all the options out in the same situation, in 1-3 short lines each, so the user compares outcomes.
- **Real.** Before writing a round, look up a source for each example: an existing file, ticket, PR or past run, in this repo or any related repo in the session's context (a child repo, a sibling the project's docs point at). Cite it in the example's brackets, naming the repo when it isn't this one, and build the situation from what it contains: a real ticket's number and title, a function's actual behaviour. A situation that hasn't happened yet still starts from a real source ("`open_grilling_session.py` opens a thread for this ticket and nobody replies"). Every ticket number and title is one you fetched this session; when you can't fetch any, say "a ticket" and build on a file. Write "hypothetical" in the brackets only when your search found no source.
- **Code as a diff.** Ask of every question: would the recommended answer change code that exists? If so, the example includes a compact `diff` of that code, quoted from the file you read, with `…` for every irrelevant stretch. A question about behaviour ("when does a session close?") counts, since the behaviour lives in code. Describe the other options' code in words, or add a second `diff` when the difference between them is the point. Use two blocks, now and after, only when nearly every line changes.

Aim for about 20 lines per question, example included, with at most 10 of code. Clarity wins over length: go over when trimming would make the question harder to understand.

The first time a session uses a glossary or technical term, explain it in a few words in place: "the interface (everything a caller must know to use the module)".

Each round the user answers reshapes the tree: settled decisions push the frontier outward and unblock questions that depended on them. Recompute the frontier and ask the next round. A question whose answer depends on another question still open in this round belongs to a _later_ round, not this one.

Finding _facts_ is your job, never the user's. When a frontier question needs a fact from the environment (filesystem, tools, etc.), dispatch a sub-agent with a fresh context window to find it; don't ask the user for anything you could look up yourself. Don't block on it: a running exploration is an unsettled prerequisite, so only the questions downstream of it wait for the sub-agent to report; ask the rest of the frontier now. The _decisions_ are the user's: put each to them and wait.

The session is done when the frontier is empty: every branch of the design tree visited, every fact looked up, nothing left silently assumed. Do not act on it until the user confirms you have reached a shared understanding.
