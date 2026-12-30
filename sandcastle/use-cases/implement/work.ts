import { checkPush } from "../../adapters/push-checks.ts";
import type { PushCheck } from "../../adapters/push-checks.ts";
import { codeList } from "../../report-core.ts";
import { ImplementStopped } from "./stopped.ts";

type Commits = { base: string; head: string };

export const leftUncommitted = (place: string): ImplementStopped =>
  new ImplementStopped(
    "failed",
    `the agent left uncommitted changes in ${place}, and every change must be committed through the brakes`,
    { publicReason: "the agent left uncommitted changes" },
  );

async function refusedBy(check: PushCheck, checkout: string, commits: Commits): Promise<string[]> {
  const checked = await checkPush(check, checkout, commits);
  if (checked.kind === "checked") return checked.refused;
  const publicReason = `the ${check} check could not run`;
  throw new ImplementStopped("failed", `${publicReason}, so nothing was pushed: ${checked.error}`, {
    publicReason,
  });
}

export async function refuseUnpublishable(checkout: string, commits: Commits): Promise<void> {
  if (commits.head === commits.base) {
    throw new ImplementStopped("failed", "the agent made no commits, so there is nothing to push");
  }
  const paths = await refusedBy("protected-paths", checkout, commits);
  const settings = await refusedBy("brake-settings", checkout, commits);
  const did = [
    paths.length > 0 && `touch the factory's protected paths: ${codeList(paths)}`,
    settings.length > 0 && `change brake settings in \`pyproject.toml\`: ${codeList(settings)}`,
  ].filter(Boolean);
  if (did.length === 0) return;
  throw new ImplementStopped(
    "failed",
    `nothing was pushed, because the agent's commits ${did.join(" and ")}`,
  );
}
