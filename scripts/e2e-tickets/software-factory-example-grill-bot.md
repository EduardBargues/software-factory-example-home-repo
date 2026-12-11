# Poll a repo listed twice only once, so an escalation isn't detected twice
## What to build

The bot polls a configured list of child repos for grilling escalations. If the same repo appears more than once in that list (a duplicated entry in the bot's polled-repos configuration), each escalation in it is currently detected once per occurrence, so the same issue would be handed to the session-opener twice in one poll pass.

A poll pass should treat the repo list as a set: each repo is polled once, keeping the order in which repos are first listed, so every escalation is detected exactly once.

## Acceptance criteria

- [ ] Polling a list that names the same repo twice detects each of its escalations exactly once.
- [ ] Escalations across several distinct repos are still all detected, in the order the repos are first listed.
- [ ] Covered as domain scenarios of the poll, written like the existing poll scenarios and in the existing given/when/then vocabulary — no test of an internal helper in isolation.
- [ ] The existing test suite, lint and strict type checking stay green.

## Out of scope

Validating repo names (malformed or non-existent repos), case-insensitive matching of repo names, and any change to how sessions are opened.

## Blocked by

None.

## Domain language

escalation, poll, grilling session.
