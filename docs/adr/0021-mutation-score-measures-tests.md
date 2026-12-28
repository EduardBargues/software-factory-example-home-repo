# The mutation score measures how good the tests are

Tests exist to check the behaviour the code implements, so a good test fails when that behaviour breaks. The factory measures this with the **mutation score**: the share of deliberate breakages (**mutants**) the tests catch. Coverage stays as a brake, but it only shows which code ran: grill-bot, with a coverage floor of 90%, scored about 86% (some 130 of 951 mutants survived) on 2026-12-27. The factory grades only the lines a branch changed: in implement and review, in CI and in the ticket record. The score of the whole of every touched file, before and after the change, or of the whole repo, is there on request; the first marks each surviving mutant new (on a changed line) or old. It leaves out the files the repo leaves out of coverage. It is a way to assess tests on demand, not a brake, so there is no minimum score and it never blocks: some surviving mutants are noise, such as a reworded log message, and a threshold would push agents to write pointless tests.

## Considered options

- **The whole of every touched file by default.** It shows a file's older gaps to whoever works on it. Rejected on 2026-12-28: only new gaps have to be closed, and grading whole files twice took over 28 minutes on the PR that built it (#456 "A mutation run can grade the whole of every touched file"). Older gaps are closed one file a day instead (#424 "A daily run closes the test gaps in one file").
- **Coverage alone.** Rejected: code can run in a test that would never notice it breaking.
- **A minimum score that blocks.** Rejected for now: agents would write tests for noise to pass. Revisit a floor that only rises once there are scores from real changes.
- **A list of survivors with no score.** Rejected: nothing to compare between changes or over time.
