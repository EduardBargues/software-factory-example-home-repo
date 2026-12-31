# The mutation score measures how good the tests are

Tests exist to check the behaviour the code implements, so a good test fails when that behaviour breaks. The factory measures this with the **mutation score**: the share of deliberate breakages (**mutants**) the tests catch. Coverage stays as a brake, but it only shows which code ran: grill-bot, with a coverage floor of 90%, scored about 86% (some 130 of 951 mutants survived) on 2026-12-27. The factory grades only the lines a branch changed: in implement and review, in CI and in the ticket record. The score of the whole of every touched file, before and after the change, of one named file, or of the whole repo, is there on request; the first marks each surviving mutant new (on a changed line) or old. It leaves out the files the repo leaves out of coverage. The score itself never blocks, and there is no minimum: some surviving mutants are noise, such as a reworded log message, and a threshold would push agents to write pointless tests.

An unanswered new gap does block. CI grades every PR in the hub and in the child repos, and a PR can't merge while a surviving mutant on a line it changed has neither a test that catches it nor a one-line reason in the PR body. CI only checks that the reason is there; review judges whether it holds. A grading that fails or takes over an hour counts as skipped: it doesn't block, and the comment on the PR says why. The review report repeats CI's answer in its own field, filled in by the runner and not by the agent.

## Considered options

- **The whole of every touched file by default.** It shows a file's older gaps to whoever works on it. Rejected on 2026-12-28: only new gaps have to be closed, and grading whole files twice took over 28 minutes on the PR that built it (#456 "A mutation run can grade the whole of every touched file"). Older gaps are closed one file a day instead (#424 "A daily run closes the test gaps in one file").
- **Coverage alone.** Rejected: code can run in a test that would never notice it breaking.
- **A minimum score that blocks.** Rejected: a strict one makes agents write tests for noise, and a loose one lets a serious gap through. Asking for a reason per gap does neither.
- **Leaving the grading to the agents that build and review.** Rejected: a PR opened any other way isn't graded, and the result is the agent's own word.
- **A list of survivors with no score.** Rejected: nothing to compare between changes or over time.
