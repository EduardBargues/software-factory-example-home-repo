# Cloud runs are kept as redacted artifacts for 30 days

Every cloud agent run (explore, implement, review) keeps its session transcript and its run summary as a GitHub Actions artifact, so `/retro` and humans can look at runs after the Actions logs expire. `run-agent` records the run and its stream-json transcript. The job's last step, the `keep-run` action, writes the run summary in the schema local runs share (`sandcastle/run-summary.ts`, `runner: "cloud"`), redacts secrets, and uploads both files. The retention period is set in one place, `RETENTION_DAYS` in `sandcastle/use-cases/run-retention/keep.ts`: 30 days.

## Considered options

- **Rely on the Actions logs.** Rejected: they expire, they hold no tool results (the logs are public, so run-agent never prints them), and they have no structured summary to compare runs by.
- **A hosted observability platform.** Rejected for now: it is a new service and a new credential, and one artifact per run is enough for `/retro` to read.
- **Commit summaries to a branch or post them as comments.** Rejected: it writes to the repo or the ticket on every run, and a transcript is far too big for a comment.
- **Upload the transcript as it is.** Rejected: a tool result can hold whatever the agent read, including a token.

## Consequences

- **Trimmed before upload.** The transcript drops what nobody reads: `tool_use_result`, the CLI's second copy of each tool result (with the runner's absolute paths), and the opaque thinking signatures. Every tool call, tool result, text and usage figure stays. Transcripts shrink by 26–47%.
- **Redaction before upload.** Known token shapes (Anthropic, GitHub, Slack, AWS keys, JWTs such as the OIDC token, whole private keys) are replaced by `<redacted:kind>` in both files. The summary must also pass the report leak check (no HTML, no local paths). A run whose summary fails, whose recorded files can't be read, or whose transcript holds a secret the redaction cannot remove cleanly (a private key missing its start or end marker), uploads nothing and says so in an error annotation and the job summary. Redaction is by pattern, so a secret of an unknown shape still gets through: keep secrets out of what the agent can read.
- **Who can read it.** Artifacts are readable by anyone who can read the repo's Actions runs, which on a public repo is everyone signed in to GitHub. The transcript holds the tool results the logs leave out.
- **Retention.** 30 days, at most the repo's own artifact retention setting, which caps it. A run worth keeping longer must be downloaded by hand. Changing the period is a one-line change, and it applies to new runs only.
- **What is lost.** A run the agent did not finish (cancelled or timed out) is kept as a `failure` with the part of the transcript it wrote. A runner that dies before the last step keeps nothing.
- **Local runs.** A local run keeps the same transcript, trimmed and redacted by its own code (`sandcastle/transcript.ts`, ADR-0023), which is less strict about private keys: it does not notice one missing its start marker, beside its run summary in `.sandcastle/logs/`. It is never uploaded and has no retention period. If the transcript holds a secret the redaction cannot remove, only the summary is kept.
- **Out of scope.** Aggregating runs across artifacts. `/retro` reads them one at a time. What must outlive them is kept in each ticket's **ticket record**, a few numbers on a branch, once per ticket (ADR-0024).
