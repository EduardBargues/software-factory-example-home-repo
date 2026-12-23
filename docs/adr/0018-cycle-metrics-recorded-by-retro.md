# Cycle metrics are recorded by each retro, not rolled up on a schedule

Every **cycle** ends in a retro, and the retro runner's own code (never the retro agent) computes that cycle's metrics from GitHub events and the run summaries and records them in the retro issue it files: override per task, **human intervention** (commits ×5, comments ×1), cost per task, the explore verdict, whether the PR reached ready for human review, and the tickets the retro filed. The **factory scorecard**, one pinned home-repo issue, is rebuilt from those retro records each time a cycle ends. There is no weekly roll-up and no new store: GitHub history and the retro issues outlive the 30-day run artifacts (ADR-0015), and the retro issue is what keeps each cycle's cost.

## Considered options

- **A weekly roll-up of success rate and cost per task (#160).** Rejected: a second job and a second cadence for the same numbers; the cycle end is already the moment the facts are complete.
- **Let the retro agent compute the metrics.** Rejected: arithmetic done by an agent drifts, as ADR-0016 found for ranking.
- **A hosted metrics store or dashboard.** Rejected: a new service and credential, for numbers GitHub can already recompute.
- **Measure the human's time on a PR.** Rejected: it measures the human's availability, not the PR's quality.

## Consequences

- A cycle ends at merge or close, or earlier when explore's verdict is not `easy-call`; each of those ends gets a retro and a record.
- A closed PR counts as an override only while its ticket stays open.
