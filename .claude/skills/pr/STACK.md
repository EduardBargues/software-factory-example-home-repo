# PR stack

The PRs of one ticket, each based on the one below it, with exactly one **one-way door**. The human reads only that one, so everything else stays out of it.

## 1. Plan it

List the PRs from the bottom up, each with what it holds and its door. Every PR but one is a two-way door, and each passes the brakes on its own.

- **Below the one-way door**: only what it depends on, such as a preparatory refactor. Place the one-way door as low as those dependencies allow.
- **The one-way door**: for a deep module's interface, only the new or changed interface and the scenarios added or edited to back it, marked as expected to fail. When changing an interface breaks its existing callers, add the smallest edit that keeps them passing, and nothing more. For any other one-way door, only the hard-to-reverse part.
- **Above it**: the PR that implements the interface and removes every marker, then the wiring, consumers and docs.

Interface changes that depend on each other are a single one-way door and share one PR.

```text
3. two-way  consumers, docs
2. two-way  implementation, markers removed   ┐ merge together, after
1. ONE-WAY  interface + scenarios             ┘ the human reads 1
```

Done when every file of the change belongs to one PR and exactly one PR is a one-way door.

## 2. Build it

`gh stack` keeps the branches in order. If it is missing: `gh extension install github/gh-stack --pin v0.3.0`.

```bash
gh stack init <bottom-branch>   # from an up-to-date main
gh stack add <next-branch>      # once the current PR's commits are done
```

Branches made with plain `git` are not a stack yet, and step 3 needs one: adopt them with `gh stack init <bottom-branch> … <top-branch>`.

To change a lower PR later, run `gh stack checkout <pr or branch>` **before** committing to it, then `gh stack rebase` and `gh stack push`. A commit pushed any other way can leave the PRs above impossible to rebase with `gh stack`.

**A second one-way door found midway** gets its own PR, as low as its dependencies allow. Tell the human there are two to read; both wait for them.

Done when every PR's work is committed on its own branch, through the hook, and `gh stack view --json` lists the branches in order.

## 3. Open it

`gh stack submit --auto --open` pushes the branches and opens the PRs. Its titles and bodies are placeholders: replace each with `gh pr edit <pr> --title … --body-file …`, following [SKILL.md](SKILL.md). Start every body with its place in the stack:

```markdown
PR 2 of 3 for #12 "Ticket title". The one to read is #34 "PR title".
```

On the one-way door itself, write "This is the one to read." instead. Only the top PR closes the ticket.

Done when every PR has its own title and body, and you have given the human the link to the one-way door.

## 4. Merge it

The human's merge is the approval of the one-way door. `gh stack merge <pr> --yes --squash` lands that PR and everything below it, all or nothing; run it only when they ask.

Merge up to a **self-contained point**: a PR where everything works and no scenario is still marked as expected to fail. An interface therefore lands together with the PR that implements it. Two-way doors below the one-way door can land earlier. The PRs left above move onto `main` by themselves.
