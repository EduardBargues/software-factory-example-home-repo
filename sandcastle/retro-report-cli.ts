import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { gh } from "./gh.ts";
import { postRetro } from "./retro-post.ts";
import type { RetroOrigin } from "./retro-post.ts";
import { buildRetroReport, retroJsonSchema } from "./retro-report.ts";
import type { RetroResult } from "./retro-report.ts";
import { stageRetro, viewPr } from "./retro-stage.ts";

const USAGE =
  "usage: retro-report-cli.ts schema | render <report-file> <body-file> | stage <pr> <repo> <origin-file> | post <report-file> <origin-file>";

const [command, a, b, c] = process.argv.slice(2);

function validated(reportFile: string): Extract<RetroResult, { ok: true }> {
  const result = buildRetroReport(readFileSync(reportFile, "utf8"), {
    repoRoot: process.cwd(),
    home: homedir(),
  });
  if (!result.ok) {
    console.error("the retro report is INVALID:");
    for (const e of result.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  return result;
}

if (command === "schema") {
  process.stdout.write(`${retroJsonSchema}\n`);
} else if (command === "render" && a && b) {
  const result = validated(a);
  writeFileSync(b, `${result.body}\n`, "utf8");
  process.stdout.write(`${result.proposals.length}\n`);
} else if (command === "stage" && a && b && c) {
  const origin = stageRetro(gh, viewPr(gh, a, b), {
    stageDir: join(".factory", "retro"),
    logsDir: join(".sandcastle", "logs"),
  });
  writeFileSync(c, `${JSON.stringify(origin)}\n`, "utf8");
} else if (command === "post" && a && b) {
  const result = validated(a);
  const origin = JSON.parse(readFileSync(b, "utf8")) as RetroOrigin;
  const posted = postRetro({ origin, summary: result.summary, proposals: result.proposals }, gh);
  console.error(
    `filed ${posted.ticket.url} with ${posted.subIssues.length} sub-issues, ${posted.recurred.length} seen before`,
  );
  process.stdout.write(`${posted.ticket.url}\n`);
} else {
  console.error(USAGE);
  process.exit(2);
}
