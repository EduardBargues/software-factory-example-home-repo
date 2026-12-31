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

## PRs

<only for a ticket that ships as several PRs: this PR's item, then the items left>
```

## Sections

Skip all preambles and keep prose brief. Use the user's domain language from `GLOSSARY.md`.

### Summary

Pick the smallest view that makes the key point clear.

- Show logic or an algorithm as pseudocode:

```text
on(save)
  if content is unchanged
    return cached result
  write new content
  return fresh result
```

- Show runtime control flow as a call tree:

```text
submitForm
  createSession
    persistPrompt
    launchAgent
  navigateToSession
```

- Show UI structure as a component tree, including state and module boundaries that matter:

```text
<SessionPage> (apps/example/src/routes/session.tsx)
  useSessionEvents()
  <SessionToolbar>
    <RunSkillButton> (packages/ui)
```

- Show file responsibility or a broad refactor as a shallow file tree:

```text
src/
├── commands/       # parses user actions
├── sessions/       # owns session state
└── transport/      # sends API requests
```

- Show component interaction, control flow, or data flow with Mermaid:

```mermaid
sequenceDiagram
    participant User
    participant UI
    participant Daemon
    User->>UI: choose command
    UI->>Daemon: send expanded prompt
    Daemon-->>UI: stream result
```

- Use `diff` when the point is what changes and the surrounding shape already exists. Match the diff shape to the topic.

For a component change:

```diff
 <SessionPage>
   useSessionEvents()
   <SessionToolbar>
+    <RunSkillButton />
   <SessionTimeline>
+    <SkillResultCard />
```

For a file-layout change:

```diff
 src/
 ├── commands/
+│   └── show-me.ts       # expands the slash command
 ├── sessions/
-└── transport.ts
+└── transport/
+    ├── client.ts
+    └── stream.ts
```

For a call-tree or call-stack change:

```diff
 submitForm
   createSession
     persistPrompt
+    expandSkillMention
     launchAgent
-  navigateToSession
+  navigateToSession
+    subscribeToEvents
```

For a state or control-flow change:

```diff
 on(save)
-  write content
+  if content is unchanged
+    return cached result
+  write new content
+  invalidate cache
```

- Show the whole block when most of it is new, when omitted context would hide ownership or order, or when the user needs a copyable target shape:

```ts
function expandSkill(command: string): string {
  const skillName = command.slice(1);
  return `use the ${skillName} skill`;
}
```

#### Guidance

Place each visual next to the short text it supports. Keep only the calls, files, props, states, and boundaries needed to answer the user's current question or the options to resolve the current discussion point.

You may use one of these, you may use several, it is unlikely you will use all of them. Use your judgement and don't overwhelm the user.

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

Give one reason per surviving mutant left; survivors that share one can share a line. CI reads these lines, and the PR can't merge while a survivor has none: start each with its locations, as full `path:line` or `path:from-to` in backticks, then the reason. Update them when a later commit moves the lines. When the grading was skipped, write `**Mutation score:** skipped, <reason>`.

### Merge Danger

Describe whether it's a one-way or two-way door. You can walk back through two-way doors, but not one-way doors. A PR that is cheap to roll back is lower risk. A change is a one-way door when it does any of these:

- creates or changes a **deep module**'s **interface**, because later code builds on it; its Summary shows the types, the field table (the `codebase-design` skill's DESIGN-AN-INTERFACE.md, "Name and explain every field") and the "when / feedback" table
- breaks a consumer outside the repo
- is hard to reverse in another way, such as data or destructive actions

The human approves a one-way door before it is built (the `implement` skill says how), and doesn't review the PR for it. Say where they approved it. A one-way door they haven't approved, or that changed since, is "not approved": name it first in the Summary, because the PR waits for them.

The blast radius is the potential impact or scope of the changes introduced by this PR. Consider all possibilities. Examples are layout shift, breakages for consumers, mobile responsiveness, etc.

### PRs

Only for a ticket that ships as several PRs (the `implement` skill plans them): name the item this PR builds and the ones left, one unchecked item each, in landing order, this PR's first. The runner writes them into the ticket's "## PRs" checklist, after its ticked items, and opens the PR with `Part of #N` while an item is left after this PR's, else `Closes #N`. When a PR merges, its item is ticked with the PR's number. A ticket's checklist after its first PR merged:

```markdown
## PRs

- [x] Read the config (#41)
- [ ] Poll each repo once
- [ ] Remove the old poller
```

Leave the section out for a ticket that ships as one PR.
