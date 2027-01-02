# ADR-0005 — Escalation via Slack grilling: an always-on Fargate bot running grill → to-spec → to-tickets

- **Status:** Accepted (design; #06 implemented, #07 in progress)
- **Date:** 2026-11-24 (revised 2026-12-02: stateless → **stateful** turns; deploy-auth options)
- **Partially superseded by:** [ADR-0013](0013-terraform-child-parked.md) (infra via the Terraform repo is parked); [ADR-0014](0014-subscription-token-claude-credential.md) (factory CI runs on a subscription token by default)

## Situation

When `explore` returns `needs-a-human`, escalation today is manual: ADR-0004 says "a
grilling/wayfinder session is launched from the hub's harness" — a human notices, clones
the hub, and drives it solo. We want a `needs-a-human` ticket to convene a **collaborative,
multi-participant** session where the requester and teammates talk with the agent, and we
want the outcome to flow back into the factory automatically as decomposed, dependency-aware
tickets — not as prose a human then has to re-file.

## Options

- **(a) Keep manual local escalation** (status quo) — zero infra, but solo, easy to miss, and no automatic hand-back into the factory.
- **(b) Native Claude-in-Slack app** — cheap, but it's generic Claude: no shared skills, no repo write-back, no factory integration.
- **(c) A dedicated Slack grilling bot** — a service that hosts the shared `grilling` / `to-spec` / `to-tickets` skills in Slack and writes the result back as factory-ready tickets.

## Choice

**(c).** A new child repo `software-factory-example-grill-bot` deploys the bot.

- **Execution model** — **one always-on Fargate service** holding a **single Slack Socket
  Mode connection**, multiplexing all grilling **threads** (routes each event by `thread_ts`).
  Chosen over one-ephemeral-task-per-session because Slack **load-balances events
  unpredictably across all connections of the same app**, so concurrent per-session tasks
  would steal each other's events. A single connection is the only shape that supports
  **concurrent** grillings. Trade-off accepted: a small always-on task instead of scale-to-zero.
- **Trigger** — the bot **polls both child repos** (app + terraform) for the
  `agent:grill-with-docs` label. State is tracked in the label itself:
  `agent:grill-with-docs → grilling:active → grilled`. `explore`'s `needs-a-human` verdict
  comment points the human at the `agent:grill-with-docs` label so escalation is discoverable.
  The **target channel** is read from the issue (a `Grill in: #channel` line in the body),
  with a configured **default channel** as fallback.
- **Per session** — the grilling runs **in a Slack thread, not a dedicated channel**: the bot
  **posts a session-opener message** to the target channel and conducts the whole session in
  **that message's thread** (single-threaded, like a Claude Code session; no channel is
  created, and the bot must be a member of the channel). It **reacts only to `@mentions`
  in the thread it owns** — never to the free discussion people have there — so a busy thread
  stays quiet until someone **tags the bot** to submit an answer (the Slack app needs the
  `app_mentions:read` scope + the `app_mention` event subscription). It clones the **hub**
  (skills, ADR-0002) + the **originating repo** (context) and runs the `grilling` skill.
  Conversation is **stateful**: the bot opens a **resumable `claude -p` session per owned
  thread** and **speaks first** — the opener names the issue, then the bot posts the opening
  questions, the first **frontier (grilling)**, in the thread. Each `@mention` **resumes** that session (`--resume`)
  with only the new answer, so Claude keeps the whole conversation — and the files it read —
  without rebuilding context every turn. *(This revises the original stateless-per-turn choice:
  statelessness forced a fresh `claude -p` to rebuild context — re-reading the issue, thread,
  and repo — on every mention, which is slow and compounds as a session grows; a grilling is a
  conversation, so we hold one.)* Concurrency safety — a **per-thread lock**, since concurrent
  resumes of one session corrupt its transcript — is **deferred** while we test one session at a
  time (tracked with the rest of the concurrency guard).
- **Ending pipeline** — when the grilling **frontier is empty**, the bot runs `to-spec` then
  `to-tickets`, surfacing their two built-in human checkpoints **in the thread** (the spec
  *seam check*, then the ticket *breakdown quiz*). The **spec is published onto the original
  issue** (which becomes the **parent/map**); the tickets become its **sub-issues** with
  **native cross-repo blocking edges** (ADR-0004). The bot applies no `agent:*` label: it
  lists the **current frontier** (unblocked children) in a **closing summary in the thread**, for a
  human to start, and sets `grilled`. *(Amended by ADR-0020; originally the bot was to label
  the frontier `agent:explore`.)*
- **Auth** — Claude auth at deploy is a **two-option decision, deferred to the deploy ticket**:
  (1) a **subscription OAuth token** (`claude setup-token` → `CLAUDE_CODE_OAUTH_TOKEN`) keeps
  `claude -p` on a Claude *subscription* (no per-token billing), but the token is **one person's**
  account — a shared bot draws on that account's rate limits, and Anthropic steers shared use
  toward a key; or (2) an **API-key service account** via **Anthropic AWS federation** (WIF
  supports AWS IAM) — metered, but clean and ToS-clear for a shared always-on service. Local-first
  dev uses the developer's own subscription login regardless; the deploy code barely differs (same
  `claude -p`, different env var). The Slack `xoxb`/`xapp` tokens and the bot's GitHub credential
  live in **SSM Parameter Store `SecureString`**, injected by the task definition; a subscription
  token lives there too and is rotated yearly. The bot's GitHub identity needs **write access to both
  child repos** (`to-tickets` creates cross-repo children).
- **Infra** — deployed **once** via the terraform repo (a new ECS/Fargate module). **No API
  Gateway** — Socket Mode needs no inbound endpoint.

## Consequences

- **Extends ADR-0004's escalation line**: "launched from the hub harness" becomes "convened
  in Slack by the grill-bot." The bot writes only to child repos. _(Amended 2027-01-02, ADR-0004: the hub holds its own tickets.)_
- **ADR-0004's blocked-gate and `to-tickets`' native edges lock together**: blocked children
  are ⛔-skipped by `explore` until their blockers close; humans **pull the frontier**.
- **Run local-first; defer the Fargate cost.** Socket Mode is outbound, so for learning the grill-bot runs on a **developer's laptop** during a session — **€0 hosting**, and `claude` locally uses a **Claude subscription** (no API tokens). The always-on Fargate deploy (ticket 12) is **deferred to "productionize"**; only then do we pay the ~€9/mo idle task for concurrent, unattended grillings. **Factory CI** runs on the owner's subscription token by default, with pay-per-token federation (WIF → Anthropic **API**) as opt-in ([ADR-0014](0014-subscription-token-claude-credential.md), which supersedes this ADR's metered factory, chosen then because a single-owner `CLAUDE_CODE_OAUTH_TOKEN` funnels every agent run through one account's rate limits), kept cheap with **Haiku 5.5 for `explore`**, Sonnet 5.6 for implement/review (the local factory runs implement/review on Opus 5.6, see `sandcastle/README.md`), and deliberate one-at-a-time runs on free public-repo Actions minutes.
- **ADRs are listed, not authored**: the spec carries an "ADR candidates" section; authoring
  stays a human/follow-up step (the bot opens no PRs in v1).
- **Build, not buy or fork** — evaluated SaaS (Devin/Factory.ai are autonomous *coders*, not requirements-grillers, and ship repos to a third party; Charlie Labs, the closest fit, is shutting down) and OSS skeletons (thin; adapting them costs ~as much as greenfield and adds a low-reputation dependency). The novel IP (grilling → spec → tickets wired into the factory) is ours regardless, so build 05–06 **greenfield on official frameworks** (Slack Bolt + Claude Code/Agent SDK), using the OSS repos as read-only reference for gotchas only. **Vercel's `eve` (June 2026) was evaluated later** — a Slack Events-API bot with GitHub/Slack **short-lived creds via Vercel Connect** and durable serverless sessions. It mirrors, and thus **validates**, our design, but adopting it would **fork the grilling IP out of the shared Claude-Code skill system** into TypeScript, add **Vercel lock-in** (Connect sits in the creds/events path) and Vercel billing. Deferred as the likely **"if we productionize" path**: its quick-win is largest at step 0, and we are past it (design + skeleton done).
- **Wayfinder stays deferred** — v1 is the one-shot `grill → spec → tickets`, not the ongoing
  multi-session map.
- v1 is **Claude-only** and single-workspace; multi-workspace and private channels are future.
