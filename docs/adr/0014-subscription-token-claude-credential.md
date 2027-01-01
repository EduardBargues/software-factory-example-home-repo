# Cloud agent runs use a subscription token by default

A repo's cloud agent runs reach Claude through one **Claude credential**, chosen per repo by the `CLAUDE_AUTH` variable: a **subscription token** (`oauth-token`, the default when unset; from `claude setup-token`, subscription billing) or **federation** (`federation`; keyless, API billing). The subscription token is the default so the factory runs on the owner's Claude plan, with no API billing. It gives up the "no long-lived secrets" stance of OIDC federation for a year-long token. Federation stays as an explicit opt-in for a repo that wants API billing. Each run uses only the chosen credential and fails before the agent starts if that credential's secret is missing.

## Considered options

- **Federation as the default, the subscription token as opt-in.** Rejected: every repo that forgot the variable billed the API, though the owner already pays for a subscription.
- **Remove federation.** Rejected: a repo shared by several people, or one that outgrows the subscription's usage limits, needs API billing without a stored key.
- **A static API key as a third choice.** Rejected: federation already gives API billing without a stored secret.
- **Infer the choice from which secret is set.** Rejected: that is the shadowing foot-gun run-agent already guards against. One credential silently winning over another.
- **Fall back to API billing when the subscription's usage limit is hit.** Rejected: it brings back the cost silently. The run fails with the CLI's own error instead.

## Consequences

- **Every repo that has not chosen federation needs the token.** A repo with no `CLAUDE_CODE_OAUTH_TOKEN` secret and no `CLAUDE_AUTH` variable fails its next agent run, naming the missing secret.
- **One owner, one repo.** The token belongs to the person who ran `claude setup-token` and is stored as that repo's `CLAUDE_CODE_OAUTH_TOKEN` secret, never as an org-wide secret shared across people. Anthropic's terms forbid sharing it, and its GitHub Actions docs recommend an API key for secrets shared across repositories.
- **Exposure.** The token is in Claude Code's environment for the run, as the federation token is, but it lasts a year instead of hours. run-agent sets Claude Code's `CLAUDE_CODE_SUBPROCESS_ENV_SCRUB=1`, so the commands the agent runs (Bash, hooks, stdio MCP servers) start without it: no `CLAUDE_CODE_OAUTH_TOKEN`, no `ANTHROPIC_IDENTITY_TOKEN_FILE`, and no `ACTIONS_ID_TOKEN_REQUEST_TOKEN` or `_URL` to mint a new federation token. Claude Code keeps them for its own calls. Still not scrubbed: the federation identity token file on disk (a short-lived GitHub OIDC token), GitHub tokens (`GITHUB_TOKEN`, `GH_TOKEN`), and any credential whose name and value the scrub doesn't recognise. On Linux the scrub also runs those commands in a bubblewrap sandbox with their own PID namespace, so they can't read the token from the run-agent step's own process environment (`/proc/<pid>/environ`); without that sandbox, they could. The sandbox needs `bwrap` and `socat`, which run-agent installs when the runner lacks them: without them every Bash command fails. Run logs mask the token as a secret, and run-agent's log redaction matches `sk-ant-` tokens.
- **Permission mode in cloud runs.** The scrub makes the CLI run in `default` permission mode whatever the task's settings say, so each cloud task's allowed and disallowed tools alone decide what it may do. Local runs keep the settings' permission mode.
- **Rotation and revocation.** The token expires after a year: regenerate it with `claude setup-token` and update the secret. If it may have leaked, do the same at once, which replaces it.
- **Usage limits.** Every agent run of the repo goes through one account. Subscription limits assume ordinary individual use and are shared with the owner's own Claude Code sessions. A run that hits them fails; re-apply the label later.
- **Terms.** On a personal plan (Consumer Terms) this relies on the unmodified Claude Code CLI, which Anthropic documents for GitHub Actions with a subscription token. It does not extend to the Agent SDK or other tools.
