# Explore closes a ticket whose behaviour already exists

When the behaviour a ticket asks for already exists, explore gives the `already-built` verdict, and the explore run closes the ticket as completed, with the report as its comment (#545 "Explore closes a ticket whose behaviour already exists"). The report's `built` field points to where the behaviour lives, one `path` and `note` per place, up to 5: an `already-built` report with no pointer is invalid, and so is a pointer under any other verdict. This is the one exception to "explore never closes a ticket": a wrong close costs a reopen, while a redundant cycle costs an implement, a review and a retro.

## Considered options

- **Give `needs-a-human` and let a human close it.** Rejected: the human's load is what the factory removes, and the pointer makes a wrong close easy to spot and undo.
- **Let implement find out, and open an empty PR.** Rejected: it spends a whole cycle to learn what explore already read.
- **Write an out-of-scope record for it.** Rejected: an out-of-scope record is for a rejected idea that could come back, not for one already built (GLOSSARY).
- **A pointer in the verdict's reason instead of a new field.** Rejected: free text can't be checked, and the factory would close tickets on a report that points nowhere.

## Consequences

- The explore report contract gained a verdict and a required field, a one-way door approved before it was built (ADR-0025). The hub's readers of the report (the local factory engine, the cloud workflows, the retro's strict copy) changed with it.
- No implement starts, no out-of-scope record is written, and no retro runs for an `already-built` ticket.
- A partly built ticket is not `already-built`: explore treats it as any other ticket.
