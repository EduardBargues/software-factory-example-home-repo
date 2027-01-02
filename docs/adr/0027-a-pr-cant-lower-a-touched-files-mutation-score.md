# A PR can't lower the mutation score of a file it touches

CI grades only the **changed lines** for **test gaps**, so a PR that deletes or weakens tests without touching code went ungraded, and the score of the code they protected dropped unseen. So each repo keeps a **mutation baseline**: one **mutation score** per graded file, on a `mutation-baseline` branch (`mutation-baseline.json`, caught and total mutants per file). A PR is graded against it, never against main graded again.

- **What a PR touches.** The code files it changes, and the code files its changed tests ran, as those tests were on main: a changed or deleted test file, or the nearest tests at or above a changed test helper (`checks/python/covered_code/`). A test runs a Python file when a line of it executes during a test, not only on import, and an engine file when it calls one of its functions. Added tests can only raise a score, so they touch nothing.
- **Whole files, within the grading budget.** When every mutant of the touched files fits the **grading budget** itself, not its 1.8-times limit (ADR-0026), so the extra runs stay under the 30-minute ceiling, CI grades them whole (`grade_whole_files`): the test gaps still come from the changed lines, and each file gets its score. When they don't fit, CI grades the changed lines as before, and the baseline is not checked for that PR; the test-gaps comment says so.
- **The check.** The test-gaps check reads the baseline and fails when a touched file scores below it, naming the file, its baseline and its new score. A **surviving mutant** answered under `**Left:**` doesn't count against the file, and a file with no baseline, new or never graded, can't fail. A lowered score passes with a written reason under `**Left:**`: the file's path in backticks, with no line, then the reason.
- **The raise.** When a PR merges, a workflow (`mutation-baseline.yml`) sets the baseline of every file its grading scored to that score: raised, set for the first time, or lowered with a reason. Files the grading didn't score keep theirs.
- **The ticket record** stops scoring mutants (ADR-0024): every PR is now checked on its own.

## Considered options

- **Grade main's side again on every PR** (`mutation-run --touched-files`). Rejected: it doubles the grading, and main was already graded when it merged.
- **The baseline on `main`, committed by the PR.** Rejected: only CI knows the scores, so every PR would need a second push and a second grading; and `main` is protected, so CI can't commit to it.
- **Grade each file whole while the rest fits, and the others on their changed lines.** Deferred: it needs a grading that mixes whole files and changed lines in one run. All or nothing was simpler, at the cost of leaving the baseline unchecked for a PR whose touched files are too big together.
- **Map a test file to code by its imports or its folder.** Rejected: an import runs every module a deep module's interface re-exports, and a folder says nothing in a repo laid out by use case.

## Consequences

- A PR that touches files with more mutants than the grading budget, together, isn't checked against the baseline. In the hub, 7 of about 150 code files were over the limit on their own on 2027-01-01; the mutant cap (ADR-0026) has since had them split.
- A file renamed gets a new baseline under its new path; the old entry stays, unused.
- Two PRs merged at the same moment race on the baseline file; the loser reads it again and writes once more, and fails only if it loses twice.
- The raise sets the score the PR's last push was graded with, not its merge result: a PR not rebased onto a later merge that touched the same file can set that file's baseline lower than the later merge left it. An unreadable baseline file is never overwritten; the raise fails instead.
- The baseline starts empty and fills as PRs merge.
- An unreadable baseline file fails no PR: the check reads it as empty, while the raise refuses to overwrite it.
