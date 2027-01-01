import { bullets, inline } from "./report-core.ts";
import type { ExploreReport } from "./report.ts";

const escapedLine = (s: string): string =>
  inline(s)
    .split(/((?<!`)(`+)(?!`).+?(?<!`)\2(?!`))/)
    .filter((_, i) => i % 3 !== 2)
    .map((part, i) => (i % 2 ? part : part.replaceAll("<", "&lt;").replaceAll(">", "&gt;")))
    .join("");

export function renderReport(r: ExploreReport): string {
  return [
    "## Request",
    escapedLine(r.request),
    "",
    ...(r.built.length
      ? [
          "## Already built",
          r.built.map((b) => `- \`${b.path}\` — ${escapedLine(b.note)}`).join("\n"),
          "",
        ]
      : []),
    ...(r.duplicates.length
      ? [
          "## Possible duplicates",
          r.duplicates.map((d) => `- ${d.ticket} — ${escapedLine(d.reason)}`).join("\n"),
          "",
        ]
      : []),
    "## Where",
    r.where.map((w) => `- \`${w.path}\` — ${escapedLine(w.note)}`).join("\n"),
    "",
    "## Blast radius",
    `**${r.blast_radius.level}** — ${escapedLine(r.blast_radius.note)}`,
    "",
    "## Door",
    `**${r.door.type}** — ${escapedLine(r.door.note)}`,
    "",
    "## Size",
    `**${r.size.prs} PR${r.size.prs === 1 ? "" : "s"}** — ${escapedLine(r.size.note)}`,
    "",
    "## Readiness",
    r.readiness.ready ? "**Ready**" : "**Not ready**",
    ...(r.readiness.gaps.length ? [bullets(r.readiness.gaps.map(escapedLine))] : []),
    "",
    "## Risks / open questions",
    bullets(r.risks.map(escapedLine)),
    "",
    `VERDICT: ${r.verdict.value} — ${escapedLine(r.verdict.reason)}`,
  ].join("\n");
}
