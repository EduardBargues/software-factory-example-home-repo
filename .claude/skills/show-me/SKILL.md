---
name: show-me
description: Help the user understand the current topic visually with concise diagrams, code-shape sketches, and focused HTML artifacts. Use when the user asks to be shown something, or before asking them to approve a one-way door.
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

### Approving a one-way door

The user knows neither the ticket's reason nor where the pieces live. Orient them first, then ask. Show four things, in this order:

1. **Why**: the problem in plain words, what this change contributes to solving it, and what it leaves to other tickets.
2. **What changes**: a Mermaid flowchart of the path the change sits on, about seven boxes, so the new piece stands out. Name each box by what it does for the user; keep files, repos and layers for the text. Colour means one thing only: exists today, new, or comes later. Say what data really is and where it is kept ("a file attached to the CI run, kept 30 days"), in a plain box: a cylinder claims a database.
3. **The interaction**: a Mermaid sequence diagram of the main path, from the person or event that starts it, through the consumer and the interface, to the dependencies.
4. **The decision**: exactly what a yes covers. For an interface, its types, its field table (the `codebase-design` skill's DESIGN-AN-INTERFACE.md, "Name and explain every field", says how to write it) and its "when / feedback" table; for anything else, what becomes hard to undo and who it affects.

When the change touches a check, a merge or a comment, add a small flowchart of what blocks the PR and what only informs.

The terminal shows Mermaid as source, so draw the diagrams in a copy of [map-template.html](map-template.html), outside the repo. Take every name from the code or the workflow file. Render the page, look at it, and open it once every diagram draws without an error. In the reply, put the why in one or two sentences, a plain-text version of the flowchart, one line each on where the code lives, who calls the interface and what triggers it, then the decision and the question.

After a yes, record the design in the ticket's body, when there is a ticket: the heading `## Approved design: <name of the one-way door>`, a line saying who approved it and when, then what the yes covers. Explore passes a one-way door only on that record.

Done when the page is open, and the reply alone tells the user why the change is worth making, where the interface lives, who calls it and what a yes covers. After a yes, done when the ticket holds the record.

### guidance

Place each visual next to the short text it supports. Keep only the calls, files, props, states, and boundaries needed to answer the user's current question or the options to resolve the current discussion point.

You may use one of these, you may use several, it is unlikely you will use all of them. Use your judgement and don't overwhelm the user.
