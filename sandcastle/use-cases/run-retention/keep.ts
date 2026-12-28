export type RunOutcome =
  | "verdict"
  | "committed"
  | "pr-opened"
  | "review-ready"
  | "review-blocked"
  | "report"
  | "failure";

export type CloudRunEnd = {
  repo: string;
  target: { kind: "issue" | "pr"; number: number };
  workflowRun: { id: number; attempt: number };
  jobStatus: "success" | "failure" | "cancelled";
  reportedOutcome?: RunOutcome;
  outcomeDetail: string;
  postedToGithub: boolean;
};

export type RunRetentionDependencies = {
  recordedRunFolder: string;
  artifactFolder: string;
  now: () => Date;
};

export type SecretKind = "anthropic" | "github" | "slack" | "aws" | "jwt" | "private-key";

export type RunRetentionRefusal =
  | { reason: "invalid-run-end"; problems: readonly string[] }
  | { reason: "invalid-agent-record"; problems: readonly string[] }
  | { reason: "unsafe-outcome-detail"; problems: readonly string[] }
  | { reason: "unredactable-transcript"; problems: readonly string[] };

export type RunRetentionFailure =
  | { reason: "unreadable-recorded-run"; fileName: string; error: string }
  | { reason: "unwritable-artifact"; error: string };

export type RunRetention =
  | {
      result: "kept";
      artifactName: string;
      retentionDays: number;
      redactedSecrets: Partial<Record<SecretKind, number>>;
    }
  | { result: "refused"; refusal: RunRetentionRefusal }
  | { result: "failed"; failure: RunRetentionFailure };

export type KeepRun = (end: CloudRunEnd, dependencies: RunRetentionDependencies) => RunRetention;

export const keepRun: KeepRun = () => {
  throw new Error("not implemented");
};
