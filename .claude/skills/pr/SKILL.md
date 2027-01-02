---
name: pr
description: "Tell a one-way door from a two-way door, and write the PR body. Use before building a change, and when writing a PR body."
metadata:
  credits:
    skill: show-me
    author: Dex Horthy
    organisation: Humanlayer
    url: "https://github.com/humanlayer/skills/blob/main/plugins/show-me/skills/show-me/SKILL.md"
---

## PR body

Use this template for writing the PR body:

```markdown
## Summary

<diagram, diff-sketch, or tree>

## Evidence

- **Before:** <screenshot/output/failing test run>
  **After:** <screenshot/output/passing test run>

## Merge Danger

**Door:** <one-way or two-way>; for a one-way door, <where the human approved it, or "not approved">

<optional: description>

**Blast Radius:** <one-word description>

<optional: potential ramifications of merge>

## Plan progress

<only for a ticket that ships as several PRs: the plan items this PR delivers, how they bring the ticket closer to done, and the parts of the plan's views they advance>

## PRs

<only for a ticket that ships as several PRs: this PR's item, then the items left, then the plan's three views>
```

## Ticket labels

Label the PR with its **ticket labels** (`GLOSSARY.md`): `part-of-ticket:<N>` while the ticket has PRs left after this one, `closes-ticket:<N>` for its last or only PR, or both. A CI check refuses a PR without one, and the factory closes a `closes-ticket` ticket on merge. By hand: `gh label create "closes-ticket:<N>" --force`, then `gh pr edit --add-label "closes-ticket:<N>"`. In the body, name the ticket as a plain link (`#N`), never `Closes #N`.

## Sections

Skip all preambles and keep prose brief. Use the user's domain language from `GLOSSARY.md`.

### Summary

Draw it with the `show-me` skill (call the Skill tool with "show-me"), aimed at the diff and written in Markdown, since a PR body holds no HTML page.

A one-way door's Summary shows `show-me`'s three views ("Showing an interface or a plan", in its GitHub form), then what the human's yes covered ("Approving a one-way door", step 3).

### Evidence

Concrete evidence that the change works. Show a before and after.

Screenshots are S-tier - when the environment is set up for it and the change is visual.

Execution-based evidence is A-tier. Test results, console output. Show the exact test that now fails and passes, using pseudocode.

When the change touches Python or engine code, add the **mutation score** from the `tdd` skill's "Grading the tests":

```markdown
- **Mutation score:** 80% (8 of 10 mutants caught); 1 more caught by a test added since
  **Left:**
  - `src/bot/poll.py:42` only rewords a log message
  - `src/bot/git.py:15`, `src/bot/git.py:20-31` equivalent values
```

Give one reason per surviving mutant left; survivors that share one can share a line. CI reads these lines, and the PR can't merge while a survivor has none: start each with its locations, as full `path:line` or `path:from-to` in backticks, then the reason. Update them when a later commit moves the lines. When CI's test-gaps comment says a touched file scores below its **mutation baseline**, raise it back with a test, or give the reason under `**Left:**` as the file's path in backticks, with no line (`` `src/bot/poll.py` the retry tests moved to the e2e suite ``). When the grading was skipped, write `**Mutation score:** skipped, <reason>`.

A survivor that stays noise whatever later PRs change gets its tool's directive in the code instead of a `**Left:**` line (the `tdd` skill gives the forms), so it isn't graded again. The pragma `# pragma: no mutate` has no room for a reason, so give each one you add a `**Left:**` line; a Stryker directive carries its own.

### Merge Danger

Describe whether it's a one-way or two-way door. You can walk back through two-way doors, but not one-way doors. A PR that is cheap to roll back is lower risk. A change is a one-way door when it does any of these:

- creates or changes a **deep module**'s **interface**, because later code builds on it
- breaks a consumer outside the repo
- is hard to reverse in another way, such as data or destructive actions

The human approves a one-way door before it is built (the `implement` skill says how), and doesn't review the PR for it. Say where they approved it. A one-way door they haven't approved, or that changed since, is "not approved": name it first in the Summary, because the PR waits for them.

The blast radius is the potential impact or scope of the changes introduced by this PR. Consider all possibilities. Examples are layout shift, breakages for consumers, mobile responsiveness, etc.

### Plan progress

Only for a ticket that ships as several PRs: name the plan items this PR delivers, in a sentence how they bring the ticket closer to done, and which boxes, files or calls of the plan's views they advance. The factory adds a link to the ticket's plan above them.

### PRs

Only for a ticket that ships as several PRs (the `implement` skill plans them): name the item this PR builds and the ones left, one unchecked item each, in landing order, this PR's first, and no ticked items. After them, draw the plan's three views (the `show-me` skill's "Showing an interface or a plan", GitHub form), each under a `###` heading so they stay in the section; a re-plan that leaves them out keeps the plan's. The factory moves them out of the PR body into the ticket's **plan**, a single comment on the ticket. A plan after the ticket's first PR merged:

```markdown
<!-- factory:plan -->
## PRs

- [x] Read the config (#41)
- [ ] Poll each repo once
- [ ] Remove the old poller
```

Leave both sections out for a ticket that ships as one PR.
