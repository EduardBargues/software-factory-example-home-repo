# Out-of-scope record format

## Where it lives

One Markdown file per rejected idea, in `docs/out-of-scope/` of the target repo: the one the idea would have changed. Name it after the idea in kebab-case (`docs/out-of-scope/slack-reactions-as-votes.md`), never after a ticket number: later requests for the same idea land in the same file.

## The file

```markdown
# <The idea, as a short noun phrase>

## Decision

<What is not built, in one or two sentences.>

## Reason

<Why, in the owner's words where they gave them.>

## Requests

- #<number> "<title>" (<YYYY-MM-DD>)
- #<retro number> "<retro title>" proposal "<proposal title>" (<YYYY-MM-DD>)
- retro of #<PR number> "<PR title>" proposal "<proposal title>" (<YYYY-MM-DD>)
```

- **Decision** and **Reason** describe the idea, not one request. Rewrite them only when the owner restates the decision.
- **Requests** grows by one line per rejection, oldest first. Each line names the ticket, or the retro ticket and the proposal, by number and title, with the date it was rejected. A request from another repo is `owner/repo#<number>`. A proposal from a retro report filed nowhere names the PR or session it audited instead.

## A match

A request matches a record when it asks for the thing the record's decision says is not built, in the record's target repo, however differently it is worded; touching the same area is not a match.
