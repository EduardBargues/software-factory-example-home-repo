# The factory adopts no triage labels

The shared skills came with a triage vocabulary that no run reacts to. The factory drops all five labels, because its own labels and GitHub's issue states already answer "what state is this ticket in?":

| Triage label | Decision | What says it instead |
|---|---|---|
| `ready-for-agent` | drop | the readiness ladder: no `agent:*` label, then `agent:explore`, then `agent:implement` |
| `needs-triage` | drop | a ticket with no `agent:*` label is `drafted` |
| `needs-info` | drop | explore's `blocked` verdict |
| `ready-for-human` | drop | the ticket's title or body says a person does it; no run starts without an `agent:*` label |
| `wontfix` | drop | closing as "not planned", plus an out-of-scope record when the idea could come back |

Skills that publish tickets apply no `agent:*` or `sf:*` label. They list the unblocked tickets, and a human starts each one with `agent:explore`, adding `sf:local` first to run it locally. Grill-bot follows the same rule, which amends ADR-0005. The optional `auto-label` workflow, which applied `agent:explore` to every ticket a collaborator opened, is removed for the same reason (amends ADR-0003 and ADR-0004). A spec carries no state label; its `Spec:` title prefix marks it.

## Considered options

- **Map `ready-for-agent` onto `agent:explore` when publishing.** Rejected: applying `agent:explore` is a human's approval to start a cycle, and an `easy-call` cycle can now run through to merge (ADR-0017).
- **Adopt `ready-for-human` for person-only tickets.** Rejected: it guards against nothing, since an unlabelled ticket is never picked up.

## Consequences

- The parked Terraform child still calls `auto-label`; its caller workflow must be deleted before it is unparked.
- Person-only tickets can't be filtered by label.
- Our copies of the imported skills differ from upstream, so re-importing them means removing the triage vocabulary again.
