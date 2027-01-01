# Factory explore checks a bug by reading the code, and never runs it

Explore reads untrusted tickets, so in the factory it stays read-only: it reads, greps and globs, and its settings deny Bash, Edit and Write. When a ticket reports a bug, explore traces the ticket's inputs through the code to the line that fails. A bug it can't trace that way gets `needs-a-human`, with what it tried in the verdict's reason, so implement never chases a failure nobody has seen (#546 "Explore sends a bug that doesn't reproduce to a human"). By hand, a person watches the session, so explore may run a test that already exists in the repo, passing the ticket's inputs only as quoted values, and never a command line the ticket supplies.

## Considered options

- **Give factory explore a shell to run the repo's tests.** Rejected: explore is the run that reads the ticket's text first, before any human or review run has seen it. A shell there turns a prompt injection in a ticket into commands on the runner.
- **Add a reproduction field to the explore report.** Rejected: it changes the report contract (a one-way door) for what the verdict's reason already carries.
- **Skip reproduction, and let implement find a phantom bug.** Rejected: implement then spends a whole run on a failure that may not exist.

## Consequences

- More bug tickets go to a human: every bug whose failure only shows when the code runs.
- The verdict's reason holds the reproduction in short, or what was tried; its length limit is unchanged.
- In cloud runs the credential scrub forces the `default` permission mode (ADR-0014), so explore's denied tools, not its `plan` mode, are what keep it read-only.
