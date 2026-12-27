import type { RetroProposal } from "./report.ts";

export { checkReport, retroJsonSchema } from "./report.ts";
export type { RetroProposal } from "./report.ts";

export type CheckRequest = { output: string; repo: string };

export type CheckDependencies = { checkout: string; home: string };

export type CheckedReport =
  | { kind: "valid"; summary: string; proposals: RetroProposal[] }
  | { kind: "invalid"; errors: string[] };
