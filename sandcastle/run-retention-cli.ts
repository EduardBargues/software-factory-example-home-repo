import { keepRun } from "./interface.ts";
import type { CloudRunEnd } from "./interface.ts";

const USAGE = "usage: run-retention-cli.ts <recorded-run-folder> <artifact-folder>";

const [recordedRunFolder, artifactFolder] = process.argv.slice(2);
if (!recordedRunFolder || !artifactFolder) {
  console.error(USAGE);
  process.exit(2);
}

const env = (name: string): string => process.env[name] ?? "";

const retention = keepRun(
  {
    repo: env("REPO"),
    target: {
      kind: env("TARGET_KIND") as CloudRunEnd["target"]["kind"],
      number: Number(env("TARGET_NUMBER")),
    },
    workflowRun: {
      id: Number(env("GITHUB_RUN_ID")),
      attempt: Number(env("GITHUB_RUN_ATTEMPT")),
    },
    jobStatus: env("JOB_STATUS") as CloudRunEnd["jobStatus"],
    ...(env("OUTCOME") && {
      reportedOutcome: env("OUTCOME") as NonNullable<CloudRunEnd["reportedOutcome"]>,
    }),
    outcomeDetail: env("DETAIL"),
    postedToGithub: env("POSTED") === "true",
  },
  { recordedRunFolder, artifactFolder, now: () => new Date() },
);

if (retention.result === "refused") {
  const { reason, problems } = retention.refusal;
  console.error(`nothing kept (${reason}): ${problems.join("; ")}`);
  process.exit(1);
}
if (retention.result === "failed") {
  const { reason, error } = retention.failure;
  console.error(`nothing kept (${reason}): ${error}`);
  process.exit(1);
}
const counts = Object.entries(retention.redactedSecrets).map(([kind, count]) => `${count} ${kind}`);
console.error(`redacted: ${counts.join(", ") || "none"}`);
process.stdout.write(`name=${retention.artifactName}\ndays=${retention.retentionDays}\n`);
