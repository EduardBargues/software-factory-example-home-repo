import { commitAt, uncommittedFiles } from "../../adapters/git.ts";
import { checkPush } from "../../adapters/push-checks.ts";
import type { PushCheck } from "../../adapters/push-checks.ts";
import { changedProtected, checkBroke, expectedFailureOf, leftUncommitted } from "./failure.ts";
import type { PreparedReview } from "./prepare.ts";

export type CheckedReviewWork =
  | { result: "accepted"; head: string }
  | { result: "stopped"; reason: string; note: string };

type Commits = { base: string; head: string };

async function refusedBy(check: PushCheck, checkout: string, commits: Commits): Promise<string[]> {
  const checked = await checkPush(check, checkout, commits);
  if (checked.kind === "broken") throw checkBroke(check, checked.error);
  return checked.refused;
}

export async function refuseProtectedChanges(checkout: string, commits: Commits): Promise<void> {
  if (commits.head === commits.base) return;
  const paths = await refusedBy("protected-paths", checkout, commits);
  const settings = await refusedBy("brake-settings", checkout, commits);
  if (paths.length + settings.length > 0) throw changedProtected(paths, settings);
}

export async function checkReviewWork(
  { head: base }: PreparedReview,
  { checkout, head: fixes }: { checkout: string; head: string },
): Promise<CheckedReviewWork> {
  try {
    const files = await uncommittedFiles(checkout);
    if (files.length > 0) throw leftUncommitted(`the checkout (${files.join(", ")})`);
    const head = await commitAt(checkout, fixes);
    await refuseProtectedChanges(checkout, { base, head });
    return { result: "accepted", head };
  } catch (error) {
    const failure = expectedFailureOf(error, []);
    if (!failure?.note) throw error;
    return { result: "stopped", reason: failure.reason, note: failure.note };
  }
}
