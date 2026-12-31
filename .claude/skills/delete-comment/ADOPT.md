# adopt

Bring a repo under the comment ban without deleting anything: the hook fails new comments, the baseline records every existing one, and the ratchet works it down. Run once per repo, interactively, on a branch off an up-to-date default branch.

## Steps

1. **Hook.** Add the hub hook to `.pre-commit-config.yaml`, after the existing repos:

   ```yaml
   - repo: https://github.com/EduardBargues/software-factory-example-home-repo
     rev: v0
     hooks:
       - id: check-comments
   ```

   Done when `pre-commit run check-comments --all-files` fails with "no .comment-baseline.json". If the hook install fails reaching a private package index, rerun with `PIP_CONFIG_FILE` pointing at a public-PyPI config (the repo's `.config/pip/pip.conf` when it has one).

2. **Baseline.** Generate it from the repo's current comments:

   ```sh
   uvx --from git+https://github.com/EduardBargues/software-factory-example-home-repo@v0 check-comments --init
   ```

   Done when `pre-commit run check-comments --all-files` passes. Commit the baseline exactly as generated.

3. **Merge base in CI.** The check compares against the base commit's baseline. Find the CI job that runs `pre-commit run --all-files` and give its `actions/checkout` step `fetch-depth: 0`. With a shallow checkout the check finds no merge base and stops guarding against a raised baseline.

4. **Ratchet caller.** Copy [`comment-ratchet-caller.yml`](comment-ratchet-caller.yml) to `.github/workflows/comment-ratchet.yml` unchanged. It passes the repo's `CLAUDE_AUTH` variable and its `FACTORY_PAT`, `CLAUDE_CODE_OAUTH_TOKEN` and `ANTHROPIC_*` secrets. Tell the user if `gh secret list` does not show `FACTORY_PAT` or `CLAUDE_CODE_OAUTH_TOKEN`. When `gh variable list` shows `CLAUDE_AUTH=federation`, check the `ANTHROPIC_*` secrets instead of the token. zizmor accepts the `@v0` pin only when the repo's zizmor config gives the hub a `ref-pin` policy, as the agent task callers already need.

5. **Labels.** Create the labels the ratchet and sweeps use:

   ```sh
   gh label create comment-ratchet --color 0E8A16 --description "Lint rule ratchet PR: sweeps one file's comments" --force
   gh label create tech-debt --color D93F0B --description "A hack an Excuse comment justified" --force
   ```

6. **Verify and open the PR.** Run `pre-commit run --all-files`. Done when every hook passes. Commit, push and open a PR (body from the `pr` skill) whose evidence is the passing hook output and the baseline total printed by `--init`.
