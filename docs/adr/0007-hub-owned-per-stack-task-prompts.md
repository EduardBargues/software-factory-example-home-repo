# Hub-owned, per-stack task prompts

**Status:** accepted

The instruction text that drives each **task** — the explore / implement / review **task prompts** — used to live inline in every **child repo**'s `.github/workflows/agent-*.yml`, duplicated across repos, and (for explore) copied a second time into the local factory's `.sandcastle/explore.prompt.md`. We make the **home repo** the single source of truth: each prompt lives once at `prompts/<stack>/<task>.prompt.md` and is pulled by cloud and local runs on the rails that already exist (cloud `load-shared-skills`, the local sandcastle hub-clone), exactly like a **shared skill**. The non-obvious part is the **granularity**: prompts are keyed on a new **stack** axis (`python`, `terraform`), *not* shared as one generic prompt and *not* owned per-repo. A child declares its stack in `factory-lock.json` (the renamed `skills-lock.json`); `run-agent` gains `task`+`stack` inputs and resolves the path; the local factory engine mirrors the same path convention, so `prompts/<stack>/<task>.prompt.md` is the one contract cloud and local runs both honour.

## Considered options

- **Per-repo ownership (rejected).** One prompt file per task in each child repo, both that repo's cloud and local runs reading it. Fully kills the intra-repo double-copy, but leaves every repo of the same stack maintaining its own copy of an identical prompt — a maintenance nightmare at the scale this factory targets (dozens of python repos; many terraform-module repos if the monorepo is ever split).
- **One generic prompt per task (rejected).** A single hub-shared prompt per task covering all stacks, with every stack-specific detail deferred to each repo's `CLAUDE.md`/`CODING_STANDARDS.md`/`.pre-commit-config.yaml`. A merge-feasibility analysis found this ~80% achievable — but the irreducible residue is Terraform's **safety core** (`no terraform apply`, `no backends/remote state`, the `CRITICAL` public-interface-breakage flag) plus its HCL testing contract (`tftest.hcl`/`mock_provider`). Genericizing those means weakening a safety gate by deferring it to a file the agent merely *should* read. Also the largest, most one-way change.
- **Per-stack, hub-owned (chosen).** Each stack gets its own *full-strength* prompt set in the hub — Terraform's safety gates stay loud and explicit in the prompt — while within-stack duplication (grill-bot ≡ python today) collapses to one shared copy. Prompts behave like shared skills (ADR-0002): authored once in the hub, pulled at the **factory pin**, uniform for repos of the same stack. Repo-specific context stays deferred to each repo's own docs, which is what lets one stack's prompts serve many repos.

## Consequences

- **A new axis, `stack`, enters the model.** It names the toolchain family a repo belongs to and selects its prompt set. It is declared per child in `factory-lock.json` and read by cloud and local runs. New shared vocabulary: **Task prompt**, **Stack** (see `GLOSSARY.md`).
- **`skills-lock.json` is renamed to `factory-lock.json`.** It had outgrown its name once it carried more than the skills pin; the glossary term **Skills pin** becomes **Factory pin**. The rename touches the privileged `load-shared-skills` action and every child repo — mechanical, a two-way door, landed with the build rather than ahead of it.
- **No new fetch mechanism.** Prompts ride the existing hub-pull rails: cloud stages `prompts/<stack>/` the way skills are staged; the local factory engine reads them straight out of the hub clone it already pulls. The build therefore **couples to the local factory engine's hub-clone work** (software-factory-example-home-repo#28) and is best done as part of it.
- **Safety gates are a per-stack invariant, not boilerplate.** When `prompts/terraform/*` are authored, Terraform's safety constraints must be carried **verbatim** — they are the reason this is per-stack rather than one-generic, and must never be genericized away.
- **Scope.** Explore migrates first (it has a live local consumer and the latent double-copy); implement/review adopt the same path when their local factory support is built. The pattern is decided for all three now.

See the wayfinder decision: software-factory-example-grill-bot#52 (T4 · Single source of truth for the three factory prompts).

> **Update ([ADR-0010](0010-local-factory-super-thin-seed.md)):** the local factory now **pulls** its `explore` prompt from `prompts/python/explore.prompt.md` with `stack` **hardcoded to `python`**, realizing the *pull* half of this ADR. T4's remaining build therefore shrinks to: read `stack` from `factory-lock.json`, add `prompts/terraform/…`, and do the `skills-lock.json`→`factory-lock.json` rename (the privileged `load-shared-skills` change).

> **Update (#152, #153):** cloud explore in the python template now reads `prompts/python/explore.prompt.md` through `run-agent`'s `task` and `stack` inputs, which resolve the prompt in the hub at the action's own pinned ref, and gets its verdict from the validated explore report. `stack` is still hardcoded per template; implement and review follow in their own tickets.
>
> **Update (#157, #186):** cloud review in the python template reads `prompts/python/review.prompt.md` the same way, so cloud and local review share one task prompt, and its outcome comes from the validated review report.
>
> **Update (#206, #208):** the procedure moves out of the task prompts into **task skills**, one shared skill per task, so a hand run and a factory run do the same thing. The task prompt only adds what an unattended run needs: which skill, where the staged inputs are, the output contract, and one untrusted-data line. Explore goes first (the `explore` skill; `prompts/python/explore.prompt.md` now holds no procedure). Implement and review follow in #209 and #210. The per-stack split still holds for the facts of an unattended run; the procedure is stack-independent.
>
> **Update (#209):** implement follows: the `implement` skill holds its procedure, `prompts/python/implement.prompt.md` holds no procedure, and implement no longer reviews its own work (review is its own task). The protected-paths line left the prompt; the factory's protected-paths check enforces it.
>
> **Update (#210):** review follows: the `review` skill holds the routing (fix, block, leave) and runs `code-review` to find problems; `prompts/python/review.prompt.md` holds no procedure. No task prompt holds one any more.
>
> **Update (#651):** a task prompt stays short: an automated check refuses one over 15 lines.
