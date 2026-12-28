export type PolledTask = "review" | "implement" | "explore";

export type TaskStart = { task: PolledTask; repo: string; number: number };

export type PollerDependencies = {
  github: typeof fetch;
  checkoutFolder: string;
  claudeCredentials: { CLAUDE_CODE_OAUTH_TOKEN?: string; ANTHROPIC_API_KEY?: string };
  runTask: (start: TaskStart) => Promise<void>;
  wait: (seconds: number) => Promise<void>;
  printLine: (line: string) => void;
};

export type PollerEnd =
  | { result: "finished" }
  | { result: "refused"; reason: string }
  | { result: "failed"; reason: string };

export type RunPoller = (
  commandLine: readonly string[],
  dependencies: PollerDependencies,
) => Promise<PollerEnd>;

export const runPoller: RunPoller = async () => {
  throw new Error("not implemented");
};
