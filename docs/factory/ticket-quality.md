# Ticket quality

A good **ticket** is one a run can act on without re-grilling. This is the single standard for
ticket quality — **shape, size, anatomy, and readiness**. The ticket-creators (grilling →
[`to-spec`](../../.claude/skills/to-spec/SKILL.md), [`wayfinder`](../../.claude/skills/wayfinder/SKILL.md),
[`to-tickets`](../../.claude/skills/to-tickets/SKILL.md)) author to it; the **explore** gate enforces
it, bouncing or splitting a ticket back to a human before implement runs.

> "Ticket", not "issue": a ticket is the unit of work (see [`GLOSSARY.md`](../../GLOSSARY.md)); an
> "issue" is the GitHub object it happens to live in.

## Shape — a tracer bullet

A build ticket cuts a **narrow but complete path through every layer** — a vertical slice that is
demoable or verifiable on its own. Not a horizontal slice of one layer ("all the schema", "all the
wiring").

It is one of three **altitudes** — keep them distinct, and don't demand one's detail of another:

- **spec** ([`to-spec`](../../.claude/skills/to-spec/SKILL.md)) — the high-fidelity plan *upstream* of
  tickets (problem, user stories, decisions).
- **ticket** (this doc) — one tracer-bullet behaviour; what **explore** and **implement** consume.
- **map / epic** ([`wayfinder`](../../.claude/skills/wayfinder/SKILL.md)) — a low-res index of a large
  effort, decomposed into tickets wired with blocking edges.

## Size — one behaviour, one module, one PR

- **behaviour** — one thing the system does, stateable as a **single user-facing verb**. If you can
  only describe it as a chain ("poll *and* resolve *and* open *and* register"), each link is a
  candidate behaviour.
- **module** — one place the change lives. Touching several layers (adapter + domain + entry point)
  for *separate* reasons is a split signal.
- **PR** — implementable and reviewable in a single pass; a handful of files, not a sprawl.

### Too-big signals

Split when any of these fire:

- **A sequence in the title or what-to-build** — `and`, `+`, `→`, `then`, `/`, or verbs joined by
  commas. A title that reads as a pipeline (`poll → open`) *is* a pipeline of behaviours.
- **The single-verb test fails** — you can't state it as one verb without a chain of steps.
- **It introduces a new long-lived mechanism** — a background thread, daemon, scheduler, or queue —
  *and* uses it. That is two tickets: build the mechanism, then the behaviour that rides it.
- **It mixes in the robustness/scale layer** (see Simplest first, below).

**Split-first, not size-last.** Don't ask "can I call this one PR?" — propose the smallest sensible
split *first*, then keep it one ticket only if every piece would be too trivial to stand alone.
Default to splitting; justify *not* splitting.

### Simplest first

Build the simplest thing that works; defer the **robustness/scale layer** to its own ticket.
Concurrency, deduplication, timeouts, caching, retries, performance tuning — none of these belong in
the ticket that first makes a behaviour work.

> Grill-bot **#6** bundled the Claude turn **and** a concurrency guard (executor, per-thread lock,
> event dedup). The guard was torn back out into **#18** mid-implementation. The turn should have been
> the ticket; concurrency its follow-up.

When a ticket is too big, split it: name the behaviours, give each its own ticket, and wire
**blocking edges** so they land in order. Prefer several small tickets with dependencies over one fat
ticket.

## Anatomy — the parts

Every build ticket has:

- **Title** — one behaviour (needs "and"/"+" → two tickets).
- **What to build** — the end-to-end behaviour from the user's view, *not* a layer-by-layer plan.
- **Acceptance criteria** — verifiable checkboxes; done vs not-done is unambiguous.
- **Out of scope** — what's deferred, *explicitly* the robustness/scale layer that simplest-first holds back.
- **Blocked by** — native `blocked-by` edges, or "None".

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
| **drafted** | *no `agent:*` label* | Title + What to build + rough Out-of-scope — enough to understand and triage |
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
