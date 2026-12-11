// Deterministic post-processing of the explore agent's raw stdout → the report that gets POSTED.
//
// Why: the explore prompt asks the agent to begin directly with the **Request** heading, but models
// (seen with haiku on grill-bot #81) still leak a working transcript first — narration, sub-agent
// `<function_results>` notices, and ABSOLUTE host paths into the sandcastle worktree, which expose
// the developer's local username/layout on a public issue. Prompt prose can't guarantee the shape,
// so the runner enforces it here, before anything leaves the machine.
//
// Contract: report = from the LAST "Request" heading before the final `VERDICT:` line, through the
// end of that VERDICT line. Everything after the verdict is dropped too. Then, on what remains:
//   - absolute worktree paths  (…/.sandcastle/worktrees/<branch>/src/x.py)  → repo-relative (src/x.py)
//   - the target repo root     (<repoRoot>/src/x.py)                        → repo-relative
//   - the home dir             (/Users/<you>/…)                             → ~/…
//   - any stray <function_results>…</function_results> block                → removed
// If there is no VERDICT line the whole output is kept (the caller already treats "no parseable
// verdict" as no-label); if there's a verdict but no Request heading, everything up to the verdict
// is kept. Both fallbacks are still path-sanitised.

const VERDICT_RE = /VERDICT:\s*`?\s*(easy-call|needs-a-human|blocked)/gi;
// A "Request" heading in any of the shapes models produce: "## Request", "**Request**",
// "1. **Request** —", "### 1. Request".
// Two shapes: (a) at line start — "## Request", "**Request**", "1. **Request** —"; (b) a markdown
// "#" heading ANYWHERE, because models glue it onto a narration line ("…the request.## Request",
// seen live on #81's re-run). Case-sensitive on purpose: narration like "request the file…" or
// "…understand the request." must not count.
const REQUEST_RE =
  /(?:^[ \t]*(?:#{1,6}[ \t]*)?(?:\d+\.[ \t]*)?(?:\*\*)?|#{1,6}[ \t]*(?:\d+\.[ \t]*)?(?:\*\*)?)Request\b/gm;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function sanitizePaths(text, { repoRoot, home } = {}) {
  let out = text.replace(/[^\s`'"(<]*\/\.sandcastle\/worktrees\/[^\s/`'")]+\//g, "");
  if (repoRoot) out = out.replace(new RegExp(escapeRe(repoRoot.replace(/\/+$/, "")) + "/", "g"), "");
  if (home) out = out.replace(new RegExp(escapeRe(home.replace(/\/+$/, "")) + "(?=/|\\b)", "g"), "~");
  return out;
}

export function extractExploreReport(raw, opts = {}) {
  let text = String(raw ?? "").replace(/<function_results>[\s\S]*?<\/function_results>/g, "");

  const verdicts = [...text.matchAll(VERDICT_RE)];
  if (verdicts.length) {
    const last = verdicts[verdicts.length - 1];
    const eol = text.indexOf("\n", last.index);
    text = eol === -1 ? text : text.slice(0, eol);
    const requests = [...text.matchAll(REQUEST_RE)].filter((m) => m.index < last.index);
    if (requests.length) text = text.slice(requests[requests.length - 1].index);
  }
  return sanitizePaths(text, opts).trim();
}

export function verdictValue(report) {
  const m = [...String(report).matchAll(VERDICT_RE)];
  return m.length ? m[m.length - 1][1].toLowerCase() : null;
}
