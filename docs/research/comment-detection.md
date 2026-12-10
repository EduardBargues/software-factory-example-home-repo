# Research: how to detect comments reliably in each language

Answers #45 for the map #44. Canonical decisions: #43 (3, 4 and 11).
This branch is never merged. The throwaway prototype is in `research/` on this branch.

## Recommendation

Use a **hybrid**: the stdlib for Python and **Pygments** for every other language, plus two small fixes around Pygments.

| Language | Detector |
|---|---|
| Python | `tokenize` for `#` comments; `ast` for docstrings (first statement of a module, class or function). Exact, because it is CPython's own parser, and no dependency. |
| Shell (`.sh`, and shebang `bash`/`sh`) | Pygments `BashLexer`, run after **heredoc masking**: a ~20-line pre-pass blanks heredoc bodies and keeps the line count. |
| YAML (including workflows and `.pre-commit-config.yaml`) | Pygments `YamlLexer`, plus **re-lexing of `run:` block scalars** with the shell path above (and `script:` blocks with `JavascriptLexer`). |
| TOML | Pygments `TOMLLexer`. |
| `.mjs` / `.js` | Pygments `JavascriptLexer`. JSDoc is a `Comment.Multiline` token. |
| HCL (later) | Pygments `TerraformLexer`. It already handles `#`, `//` and `/* */`. |
| `.gitignore`, `.env.example`, `pip.conf`, `.editorconfig` | `^\s*#` per line. These formats only allow full-line comments, so this rule is exact. `IniLexer` is an option for `.conf`/`.editorconfig`. |

This changes decision 11 in #43. #43 says "regex for shell, YAML and TOML; simple scan for `.mjs`". The measurements below show that the regex/scan route is the one that misses comments on our real code. One tokenizer for everything is also not enough, because Pygments gets Python docstrings, two heredoc forms and embedded `run:` shell wrong.

Exemptions are a post-filter on the text of each comment token, not part of detection. See the caveats for gaps in the exemption list from decision 4.

## Approaches measured

| Id | Description |
|---|---|
| **recommended** | The hybrid above. |
| pygments | Pygments for every language, including Python (`String.Doc` used as docstrings). |
| perlang | Decision 11 as written, with care taken: `tokenize`/`ast` for Python; a quote-aware and heredoc-aware `#` regex for shell, YAML and TOML; a hand-written `.mjs` scanner that knows strings, template literals with `${}` nesting, and regex literals. |
| naive | `tokenize`/`ast` for Python; `(^|\s)#` or `//` per line everywhere else. |

Corpus: the files tracked by git in the home repo at `bf5d246` (32 source files) and grill-bot at `b218398` (42 source files). The unit is a *line holding a comment*. Docstring lines count when they are not blank.

### Counts per repo

| Repo | Approach | Comment lines | Docstring lines | Exempt | Time (all files) |
|---|---|---|---|---|---|
| home | **recommended** | **579** | 0 | 9 | 41 ms |
| home | pygments | 559 | 0 | 9 | 29 ms |
| home | perlang | 569 | 0 | 9 | 9 ms |
| home | naive | 626 | 0 | 9 | 5 ms |
| grill-bot | **recommended** | **441** | **195** | 13 | 39 ms |
| grill-bot | pygments | 432 | 195 | 13 | 76 ms |
| grill-bot | perlang | 414 | 195 | 13 | 17 ms |
| grill-bot | naive | 449 | 195 | 13 | 16 ms |

A full run of all four approaches over both repos, including interpreter start-up and Pygments import, takes **0.43 s** of wall time. That is well within the ~3 s pre-commit budget.

How we checked accuracy: every line where two approaches disagreed was checked by hand. We also checked by hand every line that contains `#`, `//` or `/*` but that **recommended** did not flag (≈150 lines: URLs, `${x#*}` expansions, `#N` issue refs in strings, and heredoc bodies). Result: **0 false positives and 0 misses for recommended on both repos.** Comments in uncovered config files (row "gitignore & co" below) are not included in the table above.

### What each approach gets wrong on the real repos

| Approach | FP | Miss | Examples |
|---|---|---|---|
| naive | 55 | 0 | 42 heredoc template lines in `scripts/new-factory-repo.sh` (e.g. `:174` and `:195` are `#` lines of the generated `pyproject.toml`; `:335` is `# @@NAME@@` in the generated `CLAUDE.md`). `#` in quoted strings: home `.github/workflows/morning-rebase.yml:74`; grill-bot `.github/workflows/agent-explore.yml:110` (`printf '# Ticket #%s…'`), `scripts/setup-slack-app.sh:259` (`"(e.g. #grill-test)"`). `//` in a JS string: home `sandcastle/run-implement.mjs:434` (`"--jq", ".[0].url // \"\""`). |
| perlang | 0 | 37 | The shell quote tracker is thrown off by `\'` outside quotes in `[[ "$value" == \'*\' ]]` (`.claude/skills/wizard/template.sh:98`). It then thinks a quote is open and misses the next 9 comments (`:101`–`:139`). The same block is copied into grill-bot's `setup-slack-app.sh`, `reinstall-slack-app.sh` and `mint-factory-pat.sh`, which adds 27 more misses. A similar quoting cascade misses `scripts/new-factory-repo.sh:461`. |
| pygments | 0 | 29 | Comments inside YAML `run: \|` block scalars are invisible to `YamlLexer`, which sees one string. Home: 20 lines (`.github/actions/run-agent/action.yml:65`, `morning-rebase.yml:84`…); grill-bot: 9 (`agent-implement.yml:156`, `agent-explore.yml:202`…). |
| recommended | 0 | 0 | — |

On these two repos, Pygments' Python docstring heuristic happens to match `ast` exactly: 195 lines each.

### Adversarial fixtures (`research/adversarial.py`, 31 cases)

| Approach | Pass | Failures |
|---|---|---|
| **recommended** | **31/31** | — |
| pygments | 27/31 | `<<"END"` heredoc body lexed as code (its heredoc regex only knows `'`); heredoc ends at the first *substring* match of the terminator (`EOFX # …` ends an `EOF` heredoc early); `run:` block comment missed; a triple-quoted call argument on its own line is reported as a docstring. |
| perlang | 29/31 | Markdown `# heading` inside a YAML `prompt: \|` block reported as a comment; HCL `//` and `/* */` not seen. |
| naive | 17/31 | Every heredoc form, `#` in quoted YAML/TOML strings, TOML multi-line strings, shell multi-line strings, here-strings, `//` in template literals, HCL. |

The fixtures cover: heredocs (`<<'EOF'`, `<<EOF`, `<<-EOF`, `<<"END"`, `<< EOF`, terminator-as-substring), here-strings, `${x#…}`/`${#arr[@]}`, `#` in quoted YAML/TOML, TOML `"""` strings, `//` and `/*` in JS strings, templates, nested templates and regex literals (`/\/\/+/g`, `/[/*]/`, `/^https?:\/\//`), JSDoc, Python docstrings against triple-quoted non-docstrings, and every exempt directive.

### Exempt directives found

| Repo | Directives |
|---|---|
| home (9) | 5 node shebangs (`sandcastle/*.mjs:1`), 3 bash shebangs, `// eslint-disable-next-line` (`sandcastle/poll-explore.mjs:187`). |
| grill-bot (13) | 6 bash shebangs and 1 python shebang, `# type: ignore[no-untyped-call]` (`src/grill_bot/__main__.py:104`), 4× `# nosec B…` (`adapters/git.py:4,11`, `adapters/claude.py:11,79`), `# pragma: no cover - PIPE guarantees both` (`adapters/claude.py:87`). |

All approaches classify these the same way, because exemption is a text filter that runs after detection.

### Comments in uncovered config files (not in the tables above)

| Repo | Lines | Files |
|---|---|---|
| home | 21 | `.gitignore` (6), `sandcastle/seed/.gitignore` (6), `sandcastle/seed/.env.example` (9) |
| grill-bot | 18 | `.gitignore` (8), `.sandcastle/.gitignore` (6), `.config/pip/pip.conf` (4) |

Decision 3 ("and other config files") includes these. Map them by file name, not by extension.

## Library: Pygments

| | |
|---|---|
| Version tested | **2.21.0** (released 2026-08-17), BSD-2-Clause, `requires-python >=3.9`, pure Python, no runtime dependencies. |
| Maintenance | Active. Releases: 2.19.2 (2025-06), 2.20.0 (2026-03), 2.21.0 (2026-08). Last push to `pygments/pygments` was 2026-09-27; the repo is not archived. Widely used: it powers syntax highlighting in pip, Sphinx, Jupyter and Rich. |
| Advisories (OSV + GitHub Advisory DB, checked 2026-12-10) | **None affect ≥ 2.20.0.** The most recent is CVE-2026-4539 / GHSA-5239-wwwm-4pmq (low, ReDoS in GUID matching, fixed in 2.20.0). Older ones, all fixed long ago: CVE-2022-40896 (ReDoS, < 2.15), CVE-2021-20270 and CVE-2021-27291 (< 2.7.4), CVE-2015-8557 (< 2.1). PyPI lists no vulnerabilities for 2.21.0. |
| Pinning advice | Pin exactly (`pygments==2.21.0`) in the hook's `additional_dependencies`. Let the dependency bot propose bumps. Re-run OSV before each bump. Because every Pygments CVE so far has been a ReDoS, a pre-commit hook on our own files is low exposure. Still, keep the floor at ≥ 2.20.0. |

The stdlib parts (`tokenize`, `ast`) add no supply-chain surface.

## Caveats

1. **Gaps in the exemption list (decision 4).** Neither repo contains `# shellcheck disable=…`, `# zizmor: ignore[…]` or `# fmt: off|on` today. Even so, shellcheck and zizmor are both in the planned hook set (decision 15), and their only suppression syntax is a comment. As written, the ban makes their findings impossible to suppress. Decide whether to add them to the exempt list. The same applies to `// @ts-check` if TypeScript `checkJs` is chosen (#43 open question; `jsconfig` avoids it).
2. **Trailing prose after a directive.** `# pragma: no cover - PIPE guarantees both` (grill-bot `adapters/claude.py:87`) is a directive with a Rationale attached. The prototype exempts the whole line. The real check should exempt only the directive token and treat any leftover prose as a comment.
3. **Embedded languages are matched by key name.** `run:` is re-lexed as shell and `script:` (`actions/github-script`) as JS. `prompt: |` blocks stay plain strings, so a Markdown `# heading` in a prompt is correctly not a comment. Today there are no JS comments in `script:` blocks and no `#` lines in `prompt:` blocks in either repo. Any new key that embeds code (e.g. `shell: python` + `run:`) needs a mapping.
4. **Heredoc masking is line-based.** The opener line is still lexed by Pygments' own heredoc rule. That rule swallows the rest of the line as a string, so a comment after the opener is **missed**: `cat <<EOF # note` was verified to return nothing. Two heredocs opened on one line are not handled either. Neither pattern exists in either repo. The shipped check should strip the `<<WORD` operator from the opener line before lexing, and should have a fixture for this case.
5. **Heredoc templates still produce comments, just in the generated repos.** `scripts/new-factory-repo.sh` writes `#` comments into each new child's `pyproject.toml` (e.g. `:174`, `:195`). The check correctly ignores them in the home repo, but they become baseline entries in every new repo. Clean the template in the same sweep (decision 16).
6. **Counts differ from #43's table.** #43 has home 637 and grill-bot 466 + 224 docstrings. This research finds 579 and 441 + 195. The differences are heredoc false positives, blank docstring lines, and the 21/18 config-file lines counted separately here. Baselines should come from the real check, not from #43.
7. **Pygments' Python docstring heuristic is wrong in general.** It tags any triple-quoted string at the start of a line as a docstring. That is why Python stays on `ast`. It agrees with `ast` on today's code only by chance.
8. AI-generated research and prototype code. Have a human review it before anything here becomes the shipped check.
