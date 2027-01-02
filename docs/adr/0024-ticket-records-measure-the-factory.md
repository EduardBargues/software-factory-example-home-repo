# A ticket record measures each finished ticket

To see whether work on the factory pays off, every ticket whose PR merged or closed leaves one **ticket record** (for a ticket shipped as several PRs, after the last one: ADR-0026). Plain code writes it after the ticket's retro and the scoring of its tests end, even when they failed, so the cost is complete and no agent scores itself. Records are lines of one JSON file on a `metrics` branch of the **child repo**, and a page on GitHub Pages, whose code lives in the **home repo**, loads the records of every child repo and shows any range of tickets, of one repo or of all. The numbers are trends, never targets or gates.

Agent minutes and dollars are also kept per **task** (explore, implement, review, retro), with its stops, runs, models and tokens: once the run artifacts expire, a total can't be split again.

Failed runs are counted from GitHub Actions as well as from kept runs, because a **runner** that dies keeps nothing. A run counts when its job failed, or was cancelled after its agent started, which is how GitHub reports a timeout. The job's name says which ticket or PR it ran for, as in `explore #12`. A failed run that kept nothing still counts among its task's runs, so a task's success rate stays honest.

Coverage is measured on the merge commit, never copied from the PR body, which an agent wrote. That runs the child repo's code, so it happens in a job that can only read the repo and passes on a percentage. It is blank when the PR closed unmerged or the measurement failed. The record keeps no **mutation score**: each PR is checked against the mutation baseline instead (ADR-0027).

| Factory aspect | Question | Number |
|---|---|---|
| autonomy | How often does a ticket stop for the human? | **Stops** per ticket |
| quality | How much of the code do the tests run? | Coverage of the whole repo |
| reliability | Does a run finish with a usable result? | Failed or timed-out runs |
| speed | How long do agents work on a ticket? | Agent minutes |
| cost | What does a merged ticket cost? | Dollars of every ticket in the range, over the tickets that merged |

A record also splits the time from opening the ticket to finishing its PR: before the first run, agents working, waiting for a human (after a **stop**, and from the last run to the merge) and between runs. It is blank when a run's artifact has expired. An hour of waiting costs no agent minutes, so without this split it would stay invisible.

A record also keeps when each kept run started and finished. Runs in flight at once cross tickets and repos, so only the page, which holds every record, can count them.

The page is built around the questions someone would act on, not around one chart per number:

| Question | Answer |
|---|---|
| Is the factory getting better? | Every number for the last N tickets against the N before |
| Which task uses or wastes the most? | Cost, agent minutes, runs, failed runs and stops per task |
| How often does each task give a usable result? | Each task's success rate, its runs that didn't fail, against the N tickets before |
| How often does a merged ticket cause a bug? | The defect rate, the share of merged tickets a bug ticket names as its cause, against the N tickets before |
| How many tickets go through without me? | Share of tickets merged without a stop, per week |
| What do I get for the money? | Merged tickets and dollars, per week |
| How long from asking to merged? | The time split above, on average |
| How many runs are in flight at once? | The most runs at the same moment, per week, and the highest against the N tickets before when all of them and the tickets picked kept run times: how far up the **trust ladder** the factory runs |

A bug ticket names the ticket that caused it with a line in its body, `Caused by #12`, or `Caused by owner/repo#12` for a ticket in another repo. The page finds them with one GitHub search over every child repo, for issues the repos' owners opened, so a bug counts as soon as it is filed, whoever fixes it, and the record stays as it was written.

## Considered options

- **Langfuse, LangSmith or Arize Phoenix.** Rejected: they trace runs, tokens and cost, but their docs show no tracking of merges, coverage or mutation scores. We would still compute most of the numbers ourselves.
- **Apache DevLake.** Rejected: it needs an always-on server, and its documented webhook takes only deployments, issues and PRs.
- **Each retro records its own cycle's metrics.** Rejected: the retro is a task being measured.
- **Override rate, and counting human commits and comments after review.** Rejected: once nobody reads two-way-door PRs (ADR-0017), no corrections proves nothing.
- **Tokens as the cost.** Rejected as the headline: a cached token and a fresh one, or two models, differ widely in price. The CLI's dollar figure is an estimate at API prices, whichever Claude credential the run used.
- **Records on `main`.** Rejected: `main` is protected, so each record would need a second PR.
- **A daily job.** Rejected: running after each retro is as complete, and needs no access across repos.
- **SQLite, a CLI or Grafana.** Not now: all can be built from the same file.
- **A label naming the cause, such as `caused-by:12`.** Rejected: each repo would need a label per ticket, and a label can't name a ticket in another repo.
- **The bug ticket's record keeps its cause.** Rejected: the bug would count only once the factory finished it, and never when a person fixed it.

## Consequences

- A record missing because its job failed can be rewritten only while the ticket's run artifacts exist, 30 days (ADR-0015).
- Records written before #586 "A PR can't lower the mutation score of a file it touches" also hold a mutation score of the whole repo and of the changed lines; later ones don't.
- Records written before #647 "The ticket records page shows each task's success rate" leave failed runs that kept nothing out of a task's runs, so their success rate can read low. A stored record can't be corrected: only recording the ticket again, while its run artifacts exist, does.
- Records start when this ships; earlier tickets have none. Local runs have none either, because their summaries never leave the developer's machine.
- Records written before #649 "The ticket records page shows the peak of runs in flight" hold no run times, and no record holds the reviews of a ticket's earlier PRs or the retro of a stop at explore, so a week's peak can read low.
- Few tickets finish each week, so only large effects show, and overlapping changes can't be told apart.
- Security and legibility have no number: we found no honest measure to start with.
- Anyone can open an issue on a public repo, so the search takes only bug tickets the child repos' owners opened: otherwise a stranger could set or blank the defect rate. A collaborator's or a bot's bug ticket doesn't count, and a repo owned by an organization would need its authors named.
- The defect rate counts only bugs someone traced to a ticket. Recent tickets had less time to show their bugs, so now reads lower than before. It reads missing when GitHub's search fails or times out partway, for instance past its limit of requests without a token, or finds more than the 100 tickets one search returns.
