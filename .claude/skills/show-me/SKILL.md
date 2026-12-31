---
name: show-me
description: Help the user understand the current topic visually with concise diagrams, code-shape sketches, and focused HTML artifacts. Use when the user asks to be shown something, when presenting an interface or a plan, or before asking them to approve a one-way door.
metadata:
  credits:
    skill: show-me
    author: Dex Horthy
    organisation: Humanlayer
    url: "https://github.com/humanlayer/skills/blob/main/plugins/show-me/skills/show-me/SKILL.md"
---

Help the user understand the current topic of conversation visually. Skip the preamble and keep prose brief. Pick the smallest view that makes the key point clear.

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

```tsx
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
  const skillName = command.slice(1)
  return `use the ${skillName} skill`
}
```

- For a visual UI, layout, state comparison, or concept too dense for Mermaid, write one focused HTML file — a diagram, an infographic, or a short slide deck, whichever fits the point. Match the product's colors, type, spacing, and components; use real labels and data; support desktop and mobile. Then open it for the user:

```
Bash(open path/to/show-me-{description}.html)
```

### Showing an interface or a plan

A deep module's interface (a one-way door) or implement's plan of PRs gets three views, in this order. Take every code name from the code, the ticket or the workflow file.

1. **Data flow**: where the data starts, each step that changes it, and where it ends up, in about seven boxes. Label each box by what it does, with its code name beside it. Say what the data really is and where it is kept ("a JSON file attached to the CI run, kept 30 days"), in a plain box: a cylinder claims a database. Mark on the step it guards each **brake** (an automated check such as the tests or the grading's test-gaps check, automated review, human review) and each human approval, labelled `blocks` or `informs`.
2. **Files**: a tree of every file the change creates (`+`) or changes (`~`), each with one line on what it owns. Tests and docs that only follow the code can share one line per folder. For a plan, put each file under the PR item that touches it.
3. **Calls**: the consumer, the interface, the implementation and its dependencies, left to right. Name the function the consumer calls with its input and output types, what the interface hands its implementation, and each adapter or external it calls with what comes back.

Draw them for where they are read:

| Read in | Data flow and calls | Files |
|---|---|---|
| the terminal | `text` arrows and a call tree | `text` tree |
| GitHub: a PR body or a ticket | Mermaid flowchart and sequence diagram | `text` tree |
| an HTML page | Mermaid, in a copy of [map-template.html](map-template.html) | its `<pre>` tree |

A worked example, in the terminal, for `grading_budget` (#562 "CI refuses a PR over the grading budget before grading it"):

```text
DATA FLOW
PR opened or pushed ─> count changed lines (budget.sh ─> grading-budget BASE) ─> PrSize
  within 1.8x ─> grade the tests (mutation run) ─> test-grading.json: graded
  over 1.8x   ─> test-grading.json: too-big
                   (both: a JSON file attached to the CI run, kept 30 days)
test-grading.json ─> check-test-gaps   [automated check: blocks too-big or an unanswered gap]
                  ─> its PR comment     [informs]

FILES
checks/python/
├── grading_budget/
│   + interface.py       # exposes main, the grading-budget command
│   + command.py         # parses BASE, prints the message, exits 0 or 1
│   + grading_budget.py  # counts changed lines against the budget
└── mutation_run/
    ~ interface.py, mutation_run.py  # changed_code splits Python from engine lines
~ pyproject.toml                    # registers the grading-budget command
.github/actions/grade-tests/
+ budget.sh              # writes too-big before grading
~ action.yml             # runs budget.sh before the grading
sandcastle/use-cases/
~ test-gaps/             # too-big blocks the PR, "Too big to grade" comment
~ review/                # the review report says "too big to grade"
+ tests/grading_budget/, tests/grade_tests_action/  # within, over each limit, moved lines
~ sandcastle/tests/review/, sandcastle/tests/test-gaps/  # too-big in the report and the comment
~ GLOSSARY.md, RUNBOOK.md, ADR-0026  # define the grading budget

CALLS
budget.sh (consumer)
  grading-budget BASE -> exit 0 | 1, message on stdout          (interface.py re-exports command.main)
    pr_size(repo: Path, base: str) -> PrSize{engine, python}    (grading_budget.py)
      changed_code(repo, base) -> ChangedCode{python, engine}   (mutation_run)
        git diff BASE                                           (external)
```

Done when every name in the views is in the code or the ticket, every file the change touches is in the tree, and every brake and approval says `blocks` or `informs`.

### Approving a one-way door

The user knows neither the ticket's reason nor where the pieces live. Orient them first, then ask:

1. **Why**: the problem in plain words, what this change contributes to solving it, and what it leaves to other tickets.
2. **The three views** ("Showing an interface or a plan"). Colour means one thing only: exists today, new, or comes later.
3. **The decision**: exactly what a yes covers. For an interface, its types, its field table (the `codebase-design` skill's DESIGN-AN-INTERFACE.md, "Name and explain every field", says how to write it) and its "when / feedback" table; for anything else, what becomes hard to undo and who it affects.

Draw the page in a copy of [map-template.html](map-template.html), outside the repo. Render it, look at it, and open it once every diagram draws without an error. In the reply, put the why in one or two sentences, the three views in their terminal form, then the decision and the question.

Done when the page is open, and the reply alone tells the user why the change is worth making, how its data flows past which gates, which files it touches, who calls the interface and what a yes covers.

### guidance

Place each visual next to the short text it supports. Keep only the calls, files, props, states, and boundaries needed to answer the user's current question or the options to resolve the current discussion point.

You may use one of these, you may use several, it is unlikely you will use all of them. Use your judgement and don't overwhelm the user.
