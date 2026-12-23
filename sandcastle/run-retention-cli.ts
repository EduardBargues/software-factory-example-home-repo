import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { RETENTION_DAYS, keepRun } from "./run-retention.ts";

const USAGE = "usage: run-retention-cli.ts retention | keep <run-dir> <out-dir>";

const [command, runDir, outDir] = process.argv.slice(2);
const env = (k: string): string => process.env[k] ?? "";

if (command === "retention") {
  process.stdout.write(`${RETENTION_DAYS}\n`);
} else if (command === "keep" && runDir && outDir) {
  let transcript = "";
  try {
    transcript = readFileSync(join(runDir, "transcript.jsonl"), "utf8");
  } catch {}
  const kept = keepRun(
    readFileSync(join(runDir, "agent.json"), "utf8"),
    transcript,
    {
      repo: env("REPO"),
      target: {
        kind: env("TARGET_KIND") === "pr" ? "pr" : "issue",
        number: Number(env("TARGET_NUMBER")),
      },
      outcome: env("OUTCOME"),
      detail: env("DETAIL"),
      posted: env("POSTED") === "true",
      jobStatus: env("JOB_STATUS"),
    },
    new Date(),
  );
  if (!kept.ok) {
    console.error("nothing kept:");
    for (const e of kept.errors) console.error(`  - ${e}`);
    process.exit(1);
  }
  writeFileSync(
    join(outDir, "run-summary.json"),
    `${JSON.stringify(kept.summary, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(join(outDir, "transcript.jsonl"), kept.transcript.text, "utf8");
  const counts = Object.entries(kept.transcript.redacted).map(([k, n]) => `${n} ${k}`);
  console.error(`redacted: ${counts.length ? counts.join(", ") : "none"}`);
  process.stdout.write(`run-${kept.summary.task}-${kept.summary.target.number}\n`);
} else {
  console.error(USAGE);
  process.exit(2);
}
