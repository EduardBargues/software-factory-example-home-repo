# Cloud agent runs may use a subscription token

A repo's cloud agent runs reach Claude through one **Claude credential**, chosen per repo by the `CLAUDE_AUTH` variable: **federation** (the default; keyless, API billing) or a **subscription token** (`oauth-token`; from `claude setup-token`, subscription billing). The subscription token is an opt-in exception to the "no long-lived secrets" stance of OIDC federation. It exists so a repo owner on a Claude plan can run the factory without API billing. Each run uses only the chosen credential and fails before the agent starts if that credential's secret is missing.

## Considered options

- **Federation only.** Rejected: every cloud run bills the API even when the owner already pays for a subscription.
- **A static API key as a third choice.** Rejected: federation already gives API billing without a stored secret.
- **Infer the choice from which secret is set.** Rejected: that is the shadowing foot-gun run-agent already guards against. One credential silently winning over another.
- **Fall back to API billing when the subscription's usage limit is hit.** Rejected: it brings back the cost silently. The run fails with the CLI's own error instead.

## Consequences

- **One owner, one repo.** The token belongs to the person who ran `claude setup-token` and is stored as that repo's `CLAUDE_CODE_OAUTH_TOKEN` secret, never as an org-wide secret shared across people. Anthropic's terms forbid sharing it, and its GitHub Actions docs recommend an API key for secrets shared across repositories.
- **Exposure.** The token is in the agent's environment for the run, as the federation token is, but it lasts a year instead of hours. Run logs mask it as a secret, and run-agent's log redaction matches `sk-ant-` tokens.
- **Rotation and revocation.** The token expires after a year: regenerate it with `claude setup-token` and update the secret. If it may have leaked, do the same at once, which replaces it.
- **Usage limits.** Subscription limits assume ordinary individual use and are shared with the owner's own Claude Code sessions. A run that hits them fails; re-apply the label later.
- **Terms.** On a personal plan (Consumer Terms) this relies on the unmodified Claude Code CLI, which Anthropic documents for GitHub Actions with a subscription token. It does not extend to the Agent SDK or other tools.
