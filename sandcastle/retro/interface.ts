import type { RetroOrigin } from "../retro-post.ts";
import type { RetroProposal } from "./report.ts";

export { fileReport } from "./file.ts";
export { checkReport, retroJsonSchema } from "./report.ts";
export type { RetroOrigin } from "../retro-post.ts";
export type { RetroProposal } from "./report.ts";

export type CheckRequest = { output: string; repo: string };

export type CheckDependencies = { checkout: string; home: string };

export type CheckedReport =
  | { kind: "valid"; summary: string; proposals: RetroProposal[] }
  | { kind: "invalid"; errors: string[] };

export type FilingRequest = {
  origin: RetroOrigin;
  summary: string;
  proposals: RetroProposal[];
};

export type FilingDependencies = { github: typeof fetch };

export type Filed = { repo: string; number: number; url: string };

export type Filing =
  | { kind: "filed"; ticket: Filed; subIssues: Filed[] }
  | { kind: "not-filed"; maybePosted: string | null; reason: string };
