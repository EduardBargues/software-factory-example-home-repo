import { z } from "zod";
import { GitError, ancestorOfHead, fileAt, linesChangedSince } from "../../adapters/git.ts";
import { prBodyOf } from "./pr-body.ts";
import { adrsNamedIn, checkReport } from "./report.ts";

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

const BASELINE_FILE = ".comment-baseline.json";
const ADR_FOLDER = "docs/adr";

const baselineShape = z.object({ files: z.record(z.string(), z.int().min(0)) });

const refused = (reason: SweepRefusal): SweepRendering => ({ result: "refused", reason });

function countsIn(baseline: string | null): Map<string, number> | null {
  try {
    return new Map(Object.entries(baselineShape.parse(JSON.parse(baseline ?? "")).files));
  } catch {
    return null;
  }
}

async function render(
  { report, sweptFile, baseCommit }: SweepRequest,
  { checkoutFolder, homeFolder }: SweepDependencies,
): Promise<SweepRendering> {
  const base = await ancestorOfHead(checkoutFolder, baseCommit);
  if (base === null) return refused("base-not-in-branch");
  const counts = countsIn(await fileAt(checkoutFolder, base, BASELINE_FILE));
  if (counts === null) return refused("baseline-unreadable");
  const commentLines = counts.get(sweptFile);
  if (!commentLines) return refused("file-not-in-baseline");
  const swept = await linesChangedSince(checkoutFolder, base, sweptFile);
  if (swept.deleted + swept.added === 0) return refused("file-unchanged");

  const checked = checkReport(report, {
    sweptFile,
    commentLines,
    localFolders: [checkoutFolder, homeFolder],
  });
  if ("errors" in checked) return { result: "invalid", reportErrors: checked.errors };
  const missingAdrs: string[] = [];
  for (const { field, adr } of adrsNamedIn(checked.report)) {
    const isInFolder = adr.startsWith(`${ADR_FOLDER}/`) && adr.endsWith(".md");
    if (isInFolder && (await fileAt(checkoutFolder, "HEAD", adr)) !== null) continue;
    missingAdrs.push(`${field}: the branch has no ADR ${adr}`);
  }
  if (missingAdrs.length > 0) return { result: "invalid", reportErrors: missingAdrs };

  const adrs = await linesChangedSince(checkoutFolder, base, ADR_FOLDER);
  const linesShed = { ...swept, adrAdded: adrs.added };
  return { result: "rendered", prBody: prBodyOf(checked.report, sweptFile, linesShed) };
}

export const renderSweepPrBody: RenderSweepPrBody = async (sweep, dependencies) => {
  try {
    return await render(sweep, dependencies);
  } catch (error) {
    if (error instanceof GitError) return { result: "failed", gitError: error.message };
    throw error;
  }
};
