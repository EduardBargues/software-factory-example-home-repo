# The mutation score measures how good the tests are

Tests exist to check the behaviour the code implements, so a good test fails when that behaviour breaks. The factory measures this with the **mutation score**: the share of deliberate breakages (**mutants**) the tests catch. Coverage stays as a brake, but it only shows which code ran: grill-bot, with a coverage floor of 90%, scored about 86% (some 130 of 951 mutants survived) on 2026-12-27. The score covers the lines a branch changed, or the whole repo on request, and leaves out the files the repo leaves out of coverage. It is a way to assess tests on demand, not a brake, so it never blocks: some surviving mutants are noise, such as a reworded log message, and a threshold would push agents to write pointless tests.

## Considered options

- **Coverage alone.** Rejected: code can run in a test that would never notice it breaking.
- **A minimum score that blocks.** Rejected for now: agents would write tests for noise to pass. Revisit a floor that only rises once there are scores from real changes.
- **A list of survivors with no score.** Rejected: nothing to compare between changes or over time.
