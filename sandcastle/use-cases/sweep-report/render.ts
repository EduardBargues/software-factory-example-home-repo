export type SweepRequest = { report: string; sweptFile: string; baseCommit: string };

export type SweepDependencies = { checkoutFolder: string; homeFolder: string };

export type SweepRefusal =
  | "base-not-in-branch"
  | "baseline-unreadable"
  | "file-not-in-baseline"
  | "file-unchanged";

export type SweepRendering =
  | { result: "rendered"; prBody: string }
  | { result: "invalid"; reportErrors: readonly string[] }
  | { result: "refused"; reason: SweepRefusal }
  | { result: "failed"; gitError: string };

export type RenderSweepPrBody = (
  sweep: SweepRequest,
  dependencies: SweepDependencies,
) => Promise<SweepRendering>;

export const renderSweepPrBody: RenderSweepPrBody = async () => {
  throw new Error("not implemented");
};
