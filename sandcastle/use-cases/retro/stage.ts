export type RetroStagingRequest = { repo: string; pr: number };

export type RetroStagingDependencies = { github: typeof fetch; stageDir: string };

export type StagedRetroOrigin = {
  repo: string;
  ticket: { number: number; title: string };
  pr: { number: number; title: string; url: string; outcome: "merged" | "closed" };
};

export type RetroStaging =
  | { kind: "staged"; origin: StagedRetroOrigin }
  | { kind: "refused"; reason: string }
  | { kind: "unreadable"; reason: string };

export async function stageRetro(
  _pr: RetroStagingRequest,
  _dependencies: RetroStagingDependencies,
): Promise<RetroStaging> {
  throw new Error("not implemented");
}
