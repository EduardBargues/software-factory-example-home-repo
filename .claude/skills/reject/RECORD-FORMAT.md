# Out-of-scope record format

An **out-of-scope record** keeps one rejected idea: what was rejected, why, and every ticket or retro proposal that asked for it. Explore and `/retro` read them so a rejected idea is not raised again. Write none for something already built.

## Where it lives

One Markdown file per rejected idea, in `docs/out-of-scope/` of the repo the idea would have changed. Name it after the idea in kebab-case (`docs/out-of-scope/slack-reactions-as-votes.md`), never after a ticket number: later requests for the same idea land in the same file.

## The file

```markdown
# <The idea, as a short noun phrase>

## Decision

<What is not built, in one or two sentences.>

## Reason

<Why, in the owner's words where they gave them.>

## Requests

- #<number> "<title>" (<YYYY-MM-DD>)
- <retro ticket link> proposal "<proposal title>" (<YYYY-MM-DD>)
```

- **Decision** and **Reason** describe the idea, not one request. Rewrite them only when the owner restates the decision.
- **Requests** grows by one line per rejection, oldest first. Each line names the ticket, or the retro ticket and the proposal's title, with its title and the date it was rejected.
