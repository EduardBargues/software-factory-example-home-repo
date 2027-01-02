# Retro is a factory task with a ranked report

`retro` runs as a factory task, like explore, implement and review: one `retro` skill, run by hand or by the factory over a ticket's **cycle** staged in `.factory/`. It looks at the whole lifecycle of the ticket and its PR, from how the ticket was written to what the human did after review, and ends in a **retro report** checked by a Zod schema (`sandcastle/use-cases/retro/report.ts`), following the explore and review report pattern. Each proposal names its layer: the cheapest place a change would have caught the problem, a **brake** or an earlier one such as ticket writing or ticket quality.

**Ranking rule.** Every candidate is a proposal, except one already fixed or matching an out-of-scope record, which `summary` names or counts: none is left out for being small, hard or low-value, and the human picks which to tackle. Proposals worth building come first, then by impact over effort (`low`/`medium`/`high` = 1/2/3 over `S`/`M`/`L` = 1/2/3), ties to the higher impact. The factory ranks them, not the agent, so the order is the same every run. A report with no proposals is valid.

## Considered options

- **Keep retro a hand-run skill with free-text output.** Rejected: the factory cannot file or rank free text, and a run's output drifts with the prompt.
- **Let the agent order the proposals.** Rejected: ordering is arithmetic over two enums; a deterministic rank is cheaper and cannot drift.
- **Cap the number of proposals, or drop low-value ones.** Rejected: a small finding that recurs is how a pattern gets noticed. Low-value ones stay listed under "Not worth building", with their priced saving and trade-off.
- **A numeric score field.** Rejected: impact and effort with one-line reasons read at a glance; a score hides why.

## Consequences

- The skill must name every required report field; the `check-task-skills` hook checks it.
- The factory files only proposals with `worth_a_ticket` as tickets. The rest stay in the retro ticket in full, so the human can still file one. Any proposal that matches an open retro sub-issue is commented there, whether worth building or not.
- Staging the cycle, running it locally (`local.ts retro`), filing tickets and the cloud trigger are their own tickets under #226 "Retro runs after each ticket's cycle and files ranked proposals".
