# Ticket quality

A good **ticket** is one a run can act on without re-grilling. This is the single standard for
ticket quality — **shape, size, anatomy, and readiness**. The ticket-creators (grilling →
[`to-spec`](../../.claude/skills/to-spec/SKILL.md), [`wayfinder`](../../.claude/skills/wayfinder/SKILL.md),
[`to-tickets`](../../.claude/skills/to-tickets/SKILL.md)) author to it; the **explore** gate enforces
it, bouncing a ticket back to a human before implement runs.

> "Ticket", not "issue": a ticket is the unit of work (see [`GLOSSARY.md`](../../GLOSSARY.md)); an
> "issue" is the GitHub object it happens to live in.

## Shape — a tracer bullet

A build ticket cuts a **narrow but complete path through every layer** — a vertical slice that is
demoable or verifiable on its own. Not a horizontal slice of one layer ("all the schema", "all the
wiring").

It is one of several **altitudes** — keep them distinct, and don't demand one's detail of another:

- **goal** — an issue with no parent: what we want to achieve, why, and where it came from. A spec or
  a map is a goal unless it sits under another one. A retro ticket is a goal whose tickets are its
  proposals.
- **milestone** — a goal's sub-issue that is itself split into tickets. Optional.
- **spec** ([`to-spec`](../../.claude/skills/to-spec/SKILL.md)) — the high-fidelity plan *upstream* of
  tickets (problem, user stories, decisions).
- **ticket** (this doc) — one tracer-bullet behaviour; what **explore** and **implement** consume.
- **map** ([`wayfinder`](../../.claude/skills/wayfinder/SKILL.md)) — a low-res index of a large
  effort, decomposed into tickets wired with blocking edges.

## Parent — every ticket serves a goal

The issues with no parent are the list of what we are trying to achieve, so a ticket never sits among
them. File it under an open goal or milestone, in either repo; when none fits, agree a new goal with
the user first.

**Fix now.** When the work is too small to deserve a goal, file nothing: include it in the work in
progress, or hand it off to a new session.

**The goal carries the why, its sub-issues the what.** A goal opens with a `## Why` block (problem,
origin, impact, effort, aspects) and is labelled with one `impact:*`, one `effort:*` and, for factory
work, every `factory-aspect:*` it improves. A milestone or ticket says precisely what to do; it doesn't
repeat the why, and its labels are optional.

The parent is settled when the ticket is filed. Explore doesn't judge it.

## Size — one behaviour, PRs that fit the grading budget

- **behaviour** — one thing the system does, stateable as a **single user-facing verb**. If you can
  only describe it as a chain ("poll *and* resolve *and* open *and* register"), each link is a
  candidate behaviour.
- **module** — each deep module the change lands in. Touching several layers (adapter + domain +
  entry point) for *separate* reasons is a sign of several behaviours.
- **PR** — each PR fits the **grading budget**
  ([ADR-0026](../adr/0026-a-ticket-ships-in-prs-that-fit-the-grading-budget.md)); a ticket may need
  several. Its PRs split only for the two reasons ADR-0026 names; size never splits a ticket. When
  it holds a one-way door, the ticket also records the design a human approved
  ([ADR-0025](../adr/0025-one-way-doors-are-approved-before-they-are-built.md)).

### Several-behaviour signals

When cutting a spec into tickets, give each behaviour its own ticket. A ticket holds several when any
of these fire:

- **A sequence in the title or what-to-build** — `and`, `+`, `→`, `then`, `/`, or verbs joined by
  commas. A title that reads as a pipeline (`poll → open`) *is* a pipeline of behaviours.
- **The single-verb test fails** — you can't state it as one verb without a chain of steps.
- **It introduces a new long-lived mechanism** — a background thread, daemon, scheduler, or queue —
  *and* uses it. That is two tickets: build the mechanism, then the behaviour that rides it.
- **It mixes in the robustness/scale layer** (see Simplest first, below).

Wire **blocking edges** between a spec's tickets so they land in order.

### Simplest first

Build the simplest thing that works; defer the **robustness/scale layer** to its own ticket.
Concurrency, deduplication, timeouts, caching, retries, performance tuning — none of these belong in
the ticket that first makes a behaviour work.

> Grill-bot **#6** bundled the Claude turn **and** a concurrency guard (executor, per-thread lock,
> event dedup). The guard was torn back out into **#18** mid-implementation. The turn should have been
> the ticket; concurrency its follow-up.

## Anatomy — the parts

Every build ticket has:

- **Parent** — its goal or milestone, as a native sub-issue link.
- **Title** — one behaviour (needs "and"/"+" → two tickets).
- **What to build** — the end-to-end behaviour from the user's view, *not* a layer-by-layer plan.
- **Acceptance criteria** — verifiable checkboxes; done vs not-done is unambiguous.
- **Out of scope** — what's deferred, *explicitly* the robustness/scale layer that simplest-first holds back.
- **Blocked by** — native `blocked-by` edges, or "None".

A ticket that ships as several PRs also carries a **plan**, written by implement's first run
([ADR-0026](../adr/0026-a-ticket-ships-in-prs-that-fit-the-grading-budget.md)): a single comment on
the ticket, starting with `<!-- factory:plan -->`, holding a `## PRs` checklist, one `- [ ] <item>`
per PR in landing order, then the three views of the `show-me` skill's "Showing an interface or a
plan" (data flow with its brakes, files, calls) in Mermaid, a standard for every implement run. When
an item's PR merges, it is ticked there with the PR's number, `- [x] <item> (#<pr>)`, and implement
builds the next unchecked item. Each PR links to the plan and says which items it delivers and which
parts of the views they advance. A PR carries the label `part-of-ticket:N` while an item is left
after its own, and only the PR of the last item carries `closes-ticket:N`, which closes the ticket
when it merges. A ticket with no plan is one PR. The plan comment is the plan's single record: edit
it by hand only to re-plan the items left.

A **bug** ticket also names the ticket whose change caused it, once that is known, on its own line of the body:
`Caused by #12`, or `Caused by owner/repo#12` for a ticket in another repo. The ticket records page
counts it toward the defect rate when the repo's owner opened the bug ticket ([ADR-0024](../adr/0024-ticket-records-measure-the-factory.md)).

Two rules across all of it:

- **Domain language** — glossary terms, one word per concept, no synonyms (see [`GLOSSARY.md`](../../GLOSSARY.md)).
- **No file paths or code** — they go stale. The one exception is a decision snippet from a prototype or a
  module interface design (state machine, schema, types) inlined with a one-line note of its origin.

A **frontier** ticket (about to be built) additionally carries a short **Design / decisions** section:
the settled choices a run must honour.

## Readiness — a ladder judged at the explore gate

The anatomy is fixed; *how much is filled* scales with where the ticket sits. The rungs name positions
in the existing label flow — they are **not** new labels.

| Rung | Marker on the issue | Must have |
|------|---------------------|-----------|
| **drafted** | *no `agent:*` label* | Parent + Title + What to build + rough Out-of-scope — enough to understand and triage |
| **ready-to-explore** | **`agent:explore`** | clear enough for explore to reach a verdict; Blocked-by set |
| **ready-to-implement** | **`agent:implement`** (via explore's **`easy-call`**) | acceptance criteria verifiable, decisions settled, Design present where it matters |

Every new ticket is published as `drafted`; a human applies `agent:explore` to start it, and no
triage label marks readiness ([ADR-0020](../adr/0020-no-triage-labels.md)).

A **thin, not-yet-its-turn** ticket is a legitimate `drafted` ticket, not a defect — refine it when it
reaches the frontier.

A ticket that fails the bar is **not rejected**. Explore returns **`needs-a-human`**, and the repair
path is a **grilling**: `agent:grill-with-docs` → `grilling:active` → `grilled` →
[`to-spec`](../../.claude/skills/to-spec/SKILL.md) → fresh tickets. The standard and the grilling that
produces a good ticket are one system.

The explore task can't read this file at run time, so the `explore` skill carries a copy of the bar: its readiness rubric in `.claude/skills/explore/SKILL.md`, which hand runs and both the local and the cloud explore run use. Change them together. Grill-bot still inlines its own copy in its explore workflow until it moves to the hub prompt.

## Rejected ideas — an out-of-scope record

When the owner rejects an idea that could come back, the ticket is closed as "not planned" and the
idea is kept as an **out-of-scope record** ([ADR-0020](../adr/0020-no-triage-labels.md)). The [`reject`](../../.claude/skills/reject/SKILL.md)
skill writes it; its directory and format are in
[`RECORD-FORMAT.md`](../../.claude/skills/reject/RECORD-FORMAT.md).
