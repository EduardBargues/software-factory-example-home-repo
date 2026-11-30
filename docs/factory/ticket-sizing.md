# Ticket sizing

A ticket is the **smallest increment that stands on its own**. Keep them small so explore,
implement, and review each fit a single pass — and so a wrong turn costs one small PR, not a
large one. Used by the ticket-creators (grilling → spec, wayfinder, to-tickets) and enforced at
the **explore** gate, which splits an oversized ticket back to a human before implement runs.

## A ticket is one…

- **behaviour** — one thing the system does. If the title needs **"and"** or **"+"**, it is two
  tickets.
- **seam** — one place the change lives. Touching several architectural layers (adapter +
  domain + entry point) for *separate* reasons is a split signal.
- **PR** — implementable and reviewable in a single pass; a handful of files, not a sprawl.

## Simplest first

Build the simplest thing that works; defer the **robustness/scale layer** to its own ticket.
Concurrency, deduplication, timeouts, caching, retries, performance tuning — none of these belong
in the ticket that first makes a behaviour work.

> Grill-bot **#6** bundled the Claude turn **and** a concurrency guard (executor, per-thread lock,
> event dedup). The guard was torn back out into **#18** mid-implementation. The turn should have
> been the ticket; concurrency its follow-up.

## When a ticket is too big

Split it: name the behaviours, give each its own ticket, and wire **blocking edges** so they land
in order. Prefer several small tickets with dependencies over one fat ticket.
