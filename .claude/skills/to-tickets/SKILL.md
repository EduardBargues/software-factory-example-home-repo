---
name: to-tickets
description: Break a plan, spec, or the current conversation into a set of tracer-bullet tickets, each declaring its blocking edges, published to the configured tracker (edges as text in one file per ticket locally, or native blocking links on a real tracker).
disable-model-invocation: true
---

# To Tickets

Break a plan, spec, or conversation into a set of **tickets**: tracer-bullet vertical slices, each declaring the tickets that **block** it.

The issue tracker should have been provided to you. If not, tell the user to run `/setup-matt-pocock-skills`.

## Process

### 1. Gather context

Work from whatever is already in the conversation context. If the user passes a reference (a spec path, an issue number or URL) as an argument, fetch it and read its full body and comments.

### 2. Explore the codebase (optional)

If you have not already explored the codebase, do so to understand the current state of the code. Ticket titles and descriptions should use the project's domain glossary vocabulary, and respect ADRs in the area you're touching.

Look for opportunities to prefactor the code to make the implementation easier. "Make the change easy, then make the easy change."

### 3. Draft vertical slices

Break the work into **tracer bullet** tickets.

<vertical-slice-rules>

- Each slice cuts a narrow but COMPLETE path through every layer (schema, API, UI, tests): vertical, NOT a horizontal slice of one layer
- A completed slice is demoable or verifiable on its own
- Each slice is sized to fit in a single fresh context window
- Any prefactoring should be done first

</vertical-slice-rules>

Give each ticket its **blocking edges**: the other tickets that must complete before it can start. A ticket with no blockers can start immediately.

**Wide refactors are the exception to vertical slicing.** A **wide refactor** is one mechanical change (rename a column, retype a shared symbol) whose **blast radius** fans across the whole codebase, so a single edit breaks thousands of call sites at once and no vertical slice can land green. Don't force it into a tracer bullet; sequence it as **expand–contract**. First expand: add the new form beside the old so nothing breaks. Then migrate the call sites over in batches sized by blast radius (per package, per directory), each batch its own ticket blocked by the expand, keeping CI green batch to batch because the old form still exists. Finally contract: delete the old form once no caller remains, in a ticket blocked by every migrate batch. When even the batches can't stay green alone, keep the sequence but let them share an integration branch that all block a final integrate-and-verify ticket; green is promised only there.

### 4. Find the goal

A **goal** is an issue with no parent: what the user wants to achieve, why, and where it came from. Every ticket ends up under one, so the parentless issues read as the list of what is still to be achieved. Settle the parent by the first case that matches:

1. **The source is an issue**: it is the parent. If it has no parent itself, it is the goal.
2. **An open goal fits**: read the open goals (tracker doc's operation) in every repo the work touches, and propose the one whose outcome these tickets serve.
3. **None fits**: draft a new goal. Title it as the outcome; its body opens with `## Why` (problem, origin, impact, effort, aspects).

The goal carries the why and the labels: one `impact:*`, one `effort:*`, and on factory work every `factory-aspect:*` it improves (product work carries no aspect). If an existing goal lacks its why or a label, propose what to add. Milestones and tickets carry the what: a body precise enough to act on, which leaves the why to the goal.

Add **milestones** (sub-issues of the goal that hold tickets of their own) only when the goal is too big to read as one flat list.

**Fix now**: a draft too small to deserve a goal gets no ticket. Propose including it in the work in progress, or handing it off to a new session.

Done when every draft has a parent or is a fix now.

### 5. Quiz the user

Name the goal first, by title: existing, or new with its drafted body, and its labels. Then present the proposed breakdown as a numbered list, grouped by milestone if there are any, and the fix-nows after it. For each ticket, show:

- **Title**: short descriptive name
- **Blocked by**: which other tickets (if any) must complete first
- **What it delivers**: the end-to-end behaviour this ticket makes work
- **Labels** (optional): only those that tell the ticket apart from its goal

Ask the user:

- Is this the right goal?
- Does the granularity feel right? (too coarse / too fine)
- Are the blocking edges correct: does each ticket only depend on tickets that genuinely gate it?
- Should any tickets be merged or split further?
- Are the goal's labels right?

Iterate until the user approves the breakdown.

### 6. Publish the tickets to the configured tracker

Publish the approved tickets. **How** depends on the tracker `/setup-matt-pocock-skills` configured; the tickets are the same either way, only the shape of the blocking edges changes:

- **Local files** → write one file per ticket under `.scratch/<feature-slug>/issues/<NN>-<slug>.md`, numbered from `01` in dependency order (blockers first). Each file's "Blocked by" lists the numbers/titles it depends on. Use the per-ticket file template below: one ticket per file, never a single combined file.
- **A real issue tracker (GitHub, Linear, …)** → publish one issue per ticket in dependency order (blockers first) so each ticket's blocking edges can reference real identifiers. Use the platform's native blocking relationship where it has one; otherwise set each ticket's "Blocked by" to the blocking issues. Publish an approved new goal first, then its milestones, and make each ticket a sub-issue of its parent (tracker doc's operation). Apply the approved labels. Leave `agent:*` and `sf:*` to the user: applying `agent:explore` is the user's approval to start a ticket, and `sf:local` is their choice of runner.

End by listing the **frontier** for the user to start: every ticket whose blockers are all done. For a purely linear chain that is the first ticket. On a factory repo, the user starts one by applying `agent:explore` (cloud), or `sf:local` and then `agent:explore` (local factory).

Leave the parent issue open, and change only the why and labels the user approved.

<local-ticket-template>

# <NN>: <Ticket title>

**Goal:** the goal this ticket serves.

**What to build:** the end-to-end behaviour this ticket makes work, from the user's perspective, not a layer-by-layer implementation list.

**Blocked by:** the numbers/titles of the tickets that gate this one, or "None (can start immediately)".

- [ ] Acceptance criterion 1
- [ ] Acceptance criterion 2

</local-ticket-template>

<issue-template>

## Parent

The goal's or milestone's title followed by its reference on the tracker.

## What to build

The end-to-end behaviour this ticket makes work, from the user's perspective, not layer-by-layer implementation.

## Acceptance criteria

- [ ] Criterion 1
- [ ] Criterion 2

## Blocked by

- A reference to each blocking ticket, or "None (can start immediately)". Omit this section when blockers were set as native edges.

</issue-template>

In either form, avoid specific file paths or code snippets: they go stale fast. Exception: if a prototype produced a snippet that encodes a decision more precisely than prose can (state machine, reducer, schema, type shape), inline it and note briefly that it came from a prototype. Trim to the decision-rich parts, not a working demo, just the important bits.
