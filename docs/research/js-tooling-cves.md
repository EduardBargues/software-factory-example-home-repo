# Are Oxlint, Biome and TypeScript 7 safe to run under pre-commit?

Research for #47 (map #44, decision 15 in #43). Checked on 2026-12-10. This is research only and is never merged.

**Answer:** Yes. Oxlint, Biome and TypeScript 7 have no known CVEs or advisories in GHSA, OSV or NVD. All three are actively maintained by well-funded organisations, and all three ran cleanly on the sandcastle `.mjs` files. Oxlint and Biome have official pre-commit hook repos. TypeScript does not, so it needs a `repo: local` hook. Of the other planned hooks, two need attention:
- **gitleaks** is in security-only maintenance mode and has one **unpatched** low-severity CVE (it does not affect the standard hook invocation).
- **shellcheck-py** lags the new upstream ShellCheck 0.12.0.

## Sources

- **GitHub Advisory DB:** the global `/advisories` API, queried by ecosystem and package, and each repo's `security-advisories`.
- **OSV:** `api.osv.dev/v1/query`, queried both for the pinned version and for all versions.
- **NVD:** CVE API 2.0 keyword search.
- **Versions:** GitHub releases, `npm view` and the PyPI JSON API.

Only package and tool names were sent to these public services. No repository content was sent.

## Pin table

"Age" is measured on 2026-12-10. **Recommendation:** pin versions that are at least 7 days old as a supply-chain cooldown, and let Renovate or Dependabot propose bumps.

| Tool | Pin | Released | Advisory status | Maintenance | pre-commit wiring |
|---|---|---|---|---|---|
| **Oxlint** | `1.97.0` (mirror rev `v1.97.0`; use `v1.96.0` if you need the 7-day cooldown) | 2026-12-07 | None in [GHSA](https://github.com/advisories?query=oxlint), OSV (`npm/oxlint`, `crates.io/oxc_linter`) or NVD | [oxc-project/oxc](https://github.com/oxc-project/oxc): about 24k stars, weekly releases, backed by VoidZero | Official mirror [`oxc-project/mirrors-oxlint`](https://github.com/oxc-project/mirrors-oxlint), hook `oxlint`, `language: node` (`additional_dependencies: oxlint@<ver>`). Needs Node `^20.19 \|\| >=22.12` |
| **Biome** | `2.6.10` (rev `v2.6.10`) | 2026-12-03 | None in [GHSA](https://github.com/biomejs/biome/security), OSV or NVD | [biomejs/biome](https://github.com/biomejs/biome): about 26k stars, releases every 1–2 weeks, community org with sponsors | Official [`biomejs/pre-commit`](https://github.com/biomejs/pre-commit). Use hook `biome-ci` (check only, no writes) or `biome-format`. `language: node`, Node `>=14.21.3`. The mirror tags now follow Biome versions |
| **TypeScript 7** | `typescript@7.0.2` (stable). 7.1 is at RC (`7.1.1-rc`) | 2026-07-08 | None in GHSA, OSV (`npm/typescript`) or NVD | [microsoft/TypeScript](https://github.com/microsoft/TypeScript), maintained by Microsoft. The native port was moved back into the main repo. [`microsoft/typescript-go`](https://github.com/microsoft/typescript-go) is **archived**, and `@typescript/native-preview` is frozen at a July dev build, so do not use it | No official hook. Use `repo: local`, `language: system`, `entry: npm --prefix sandcastle exec -- tsc -p sandcastle/jsconfig.json`, `pass_filenames: false`. The binary is `tsc`, not `tsgo` (renamed from the RC onward). Node `>=16.20` |
| pre-commit (framework) | `4.7.0` | 2026-10-13 | None | Active, about 16k stars | Python `>=3.11`. The local machine has 4.2.0, so upgrade it |
| pre-commit-hooks | `v6.0.0` | 2025-08-09 | None ([GHSA](https://github.com/pre-commit/pre-commit-hooks/security), OSV) | Stable and mature. Commits continue, but releases are infrequent by design | Official repo, `language: python` |
| **gitleaks** | `v8.30.1` | 2026-03-21 | **[CVE-2026-124039](https://nvd.nist.gov/vuln/detail/CVE-2026-124039), unpatched** in all versions up to 8.30.1 (CVSS 3.1 3.3, low): `--report-path` files are created world-readable. Fixed in 8.30.1: [CVE-2026-63728](https://nvd.nist.gov/vuln/detail/CVE-2026-63728) (template injection in report templates) | **Maintenance mode.** The README says it is "feature complete… security patches only". The author has moved to [Betterleaks](https://github.com/betterleaks/betterleaks), which is still at `v2.0.0-rc.18` with no stable release. Only Dependabot commits since March | Official hook `gitleaks`, `language: golang`. Its entry is `gitleaks git --pre-commit --redact --staged`, which **does not use `--report-path`**, so the open CVE does not apply. Keep `--redact` and never add `--report-path` |
| actionlint | `v1.7.12` | 2026-03-30 | None (GHSA, OSV `Go/github.com/rhysd/actionlint`, NVD) | Single maintainer (rhysd). Last commit in April 2026 and no release for about 8 months. Watch this | Official hook `actionlint`, `language: golang`. A `-docker` variant and a `-system` variant also exist |
| zizmor | `v1.33.1` | 2026-11-22 | Fixed: [GHSA-f42p-wjw5-97qh / CVE-2026-102289](https://github.com/advisories/GHSA-f42p-wjw5-97qh) (high: debug logging printed GitHub credentials). It affects **only `=1.27.0`** and was patched in 1.28.0. The pin is not affected | zizmorcore org (Trail of Bits origin), releases every 2–3 weeks | Official [`zizmorcore/zizmor-pre-commit`](https://github.com/zizmorcore/zizmor-pre-commit), `language: python`. It also scans `.pre-commit-config.yaml` |
| shellcheck | `shellcheck-py` `v0.11.0.1` | 2025-08-09 | None for ShellCheck itself. NVD hits are for third-party IDE extensions, not the CLI | Upstream [koalaman/shellcheck](https://github.com/koalaman/shellcheck) is active and released `v0.12.0` on 2026-12-03. The `shellcheck-py` wrapper has **not caught up yet** | Upstream has no `.pre-commit-hooks.yaml`, so use [`shellcheck-py/shellcheck-py`](https://github.com/shellcheck-py/shellcheck-py), hook `shellcheck`, `language: python`. Move to `v0.12.0.1` when it is published |
| ruff | `v0.17.6` (rev `v0.17.6` of `ruff-pre-commit`). `0.17.7` was released today | 2026-11-19 | None (GHSA, OSV, NVD) | Astral, weekly releases | Official [`astral-sh/ruff-pre-commit`](https://github.com/astral-sh/ruff-pre-commit), hooks `ruff-check` and `ruff-format` |
| mypy | `v2.4.1` | 2026-10-28 | None (GHSA, OSV, NVD) | python/mypy, active | Official [`pre-commit/mirrors-mypy`](https://github.com/pre-commit/mirrors-mypy). Python `>=3.10`. Third-party stubs go in `additional_dependencies` |

`npm audit` on `oxlint@1.97.0 @biomejs/biome@2.6.10 typescript@7.0.2 @types/node@22` found 0 vulnerabilities. Oxlint and Biome have no runtime npm dependencies, only per-platform binary packages.

## TypeScript 7 `checkJs` feasibility

**This works without per-file `// @ts-check`.** A `jsconfig.json` with `"checkJs": true`, `"allowJs": true`, `"noEmit": true`, `"module"/"moduleResolution": "nodenext"` and `"include": ["*.mjs"]` makes `tsc` 7.0.2 check all 5 sandcastle `.mjs` files. As a sanity check, an injected error, `(1).toUpperCase()`, was reported as TS2339.

Two caveats:

1. **TS 7 enables `strict` by default.** With the default settings there are 42 errors, mostly TS7006 (implicit `any` parameters) and TS18046 (`err` is `unknown`). With `"strict": false` there are **0 errors**. Start with `"strict": false` and ratchet it up later, or add JSDoc types first.
2. **Type resolution needs `node_modules`.** Under an isolated `language: node` hook env (with `additional_dependencies: [typescript, @types/node]`), `tsc` cannot see `@types/node` or `@ai-hero/sandcastle`. That produces TS2688/TS2591 (`process`, `node:*` not found). Fix this as follows:
   - Add `typescript@7.0.2` and `@types/node` as `devDependencies` of `sandcastle/package.json`.
   - Run the hook as `language: system` from the sandcastle `node_modules`.
   - In CI, run `npm ci --prefix sandcastle` before `pre-commit run --all-files`.

## Local trial (sandcastle `.mjs`, 1,177 lines, 5 files; macOS arm64, Node 25.9.0)

Tools were installed into a scratch directory with `--ignore-scripts`. Nothing was committed apart from this file.

| Check | Result | Time |
|---|---|---|
| `oxlint` (default rules, 96 rules) | 0 warnings, 0 errors | about 0.09 s |
| `oxlint -D suspicious -D pedantic` | A few pedantic hits, for example `no-promise-executor-return` and `prefer-import-meta-properties`. These are informational | — |
| `biome format` (defaults: tabs, width 80) | 5 of 5 files would be reformatted | about 0.2 s |
| `biome format --indent-style=space --line-width=100` | 4 of 5 files would still change. A one-time `biome format --write` is needed when this is adopted | about 0.2 s |
| `tsc -p jsconfig.json` (TS 7.0.2, `strict: false`) | 0 errors | about 0.13 s |
| Full `pre-commit run --all-files` (oxlint mirror + `biome-ci` + local tsc) | Cold (env install): about 12 s. Warm: **about 0.8 s** total | — |

Speed is well within the ~3 s budget.

## Risks and recommendations

- **gitleaks:** maintenance mode, plus an open low-severity CVE. Keep it for now, because the standard hook is not affected (no `--report-path`, `--redact` is on). Re-evaluate Betterleaks once v2 ships a stable release. Never pass `--report-path` in CI.
- **actionlint:** single maintainer and no release since March 2026. There are no advisories. Keep it, but watch it.
- **shellcheck-py:** lags upstream 0.12.0. Pin `v0.11.0.1` now and bump when `v0.12.0.1` appears.
- **TypeScript:** pin `typescript@7.0.2`, not 7.1 RC. Do not use `@typescript/native-preview` or `typescript-go`, because both are frozen or archived.
- **Pinning hygiene:**
  - Pin `rev:` to tags. Ideally use commit SHAs with `# frozen: vX` via `pre-commit autoupdate --freeze`.
  - Keep a 7-day release-age cooldown, which affects today's `ruff 0.17.7` and `oxlint 1.97.0`.
  - Re-run GHSA/OSV checks on every bump.
- **Node:** CI and developer machines need Node `>=22.12` (or `^20.19`) for Oxlint.
- **pre-commit:** upgrade the local pre-commit (4.2.0) to 4.7.0.
- **Review:** AI-generated configs and hooks need human peer review before they are adopted.
