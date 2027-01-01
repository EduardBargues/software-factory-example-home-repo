# sweep

Delete every comment in one file, send each one where its category says, lower the file's baseline entry to 0 and open one PR. The same steps run interactively and AFK, so decide with the rules below instead of asking.

## Steps

1. **Pick the file.** Use the path the user gave. Otherwise take the file with the highest count in `.comment-baseline.json`, breaking ties by path. Start from an up-to-date default branch, on a new branch `comment-ratchet/<file-slug>`. Note the base commit SHA: every old location you report is `path:line` at that commit.

2. **Inventory.** Delete the file's entry from `.comment-baseline.json`, then run `pre-commit run check-comments --all-files`. With no allowance left, the check fails listing every comment in the file as `path:line  text`. That listing is the inventory, not your own reading of the file: the check knows which lines are comments (heredocs, embedded scripts, exempt tool directives). Consecutive lines that carry one thought form one comment.

3. **Classify.** Give each comment one category. The first match wins, so a comment that hints at a hack is an Excuse even if it also explains a why:
   1. **Excuse**: justifies a hacky implementation (a workaround, a "for now", a known-wrong shortcut).
   2. **Decision record**: explains a non-obvious *why* the code cannot say.
   3. **Stale**: describes code, history or plans that no longer hold.
   4. **Tautology**: repeats what the code already says.

   Done when every inventory line belongs to exactly one classified comment.

4. **Act** on each comment by category:
   - **Tautology, Stale**: delete it.
   - **Excuse**: delete it, and group Excuses by the underlying hack. For each hack, read the open issues (`gh issue list --label tech-debt --state open`). If one already covers the hack, comment on it with the new locations. Otherwise file one issue labelled `tech-debt` in this repo: the hack, every location it was excused (old `path:line`, comment text), and why it is a hack. If the hacked code was copied from a home-repo file (the wizard template, a `templates/<stack>/` file), add "Source is in the home repo: `<hub path>`" so a person moves the issue there.
   - **Decision record**: move it to the first destination that fits:
     1. **An ADR**, when the decision is hard to reverse, surprising without context and the result of a real trade-off. Draft it in this PR in `docs/adr/`, following the `domain-modeling` skill's `ADR-FORMAT.md` and continuing the repo's numbering.
     2. **The code**: a name, a type, a test that pins the behaviour, or the doc that tells agents how to use this file (the skill that ships a template). If that doc already says it, record the doc as the destination.
     3. **The PR body**: quoted in the "Decision records moved" section.
     4. **Nowhere**: delete it.

   Removing a comment changes no behaviour. Where a comment trails code, delete only the comment. Where a docstring is a body's only statement, leave `...` in its place. Where another file points at a comment (a marker, a section banner), repoint it at code in the same PR: `git grep` each deleted marker's words.

5. **Verify.** Run `pre-commit run check-comments --all-files` until it passes: the first run lowers the baseline itself, so stage `.comment-baseline.json` and run again. Then run `pre-commit run --all-files` and the repo's tests. Done when every hook and test passes and the file has no entry in `.comment-baseline.json`.

6. **Count lines shed** (interactive only; AFK, the ratchet counts them): deletions minus additions in the swept file, from `git diff --numstat <base> -- <path>`. Count ADR lines added separately.

7. **Open the PR.** Commit, push, and open a PR titled `Sweep comments from <path>`, labelled `comment-ratchet`. Write the body with the `pr` skill, then add:

   ```markdown
   ## Classification

   | Old location | Comment | Category |
   |---|---|---|
   | `path:line` | first line of the comment | Tautology / Stale / Excuse / Decision record |

   ## Decision records moved

   | Old location | Destination |
   |---|---|
   | `path:line` | ADR-NNNN / `symbol` or test / this PR / deleted |

   <each Decision record whose destination is this PR, quoted in full under its old location>

   ## Excuses

   - #N "<issue title>": filed / extended, with locations `path:line`, …

   ## Lines shed

   `<path>`: N lines shed (D deleted, A added). ADR lines added: M.
   ```

   Leave out the "Decision records moved" or "Excuses" section when it has no rows. Done when the PR exists and its body accounts for every inventory line.

   **AFK** (the `CI` environment variable is set): you have no push credentials and write no PR body. Commit and stay on the branch with a clean tree, then end with the sweep report, the structured output the task asks for; its field descriptions say what goes where. The Lint rule ratchet task validates the report against the branch, renders the PR body from it, pushes the branch and opens the labelled PR. An invalid report opens nothing.
