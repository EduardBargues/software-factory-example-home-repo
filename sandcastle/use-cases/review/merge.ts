import type { MergeStepRequest } from "./merge-request.ts";

export type MergeStepDependencies = {
  github: typeof fetch;
  wait: (ms: number) => Promise<void>;
  print: (text: string) => void;
};

export type MergeStepEnd = {
  outcome: "merged" | "left" | "failure";
  detail: string;
  posted: boolean;
};

export async function runMergeStep(
  _request: MergeStepRequest,
  { print }: MergeStepDependencies,
): Promise<MergeStepEnd> {
  const detail = "the merge step is not built yet";
  print(detail);
  return { outcome: "failure", detail, posted: false };
}
