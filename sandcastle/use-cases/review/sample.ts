import { GithubError } from "../../adapters/github/client.ts";
import { addLabels, closedPullsLabelled } from "../../adapters/github/issues.ts";
import type { PrRef } from "./merge-request.ts";

export const FACTORY_MERGED = "factory-merged";

export const SAMPLE_ME = "sample-me";

const SAMPLE_EVERY = 10;

async function labelFactoryMerge(pr: PrRef, github: typeof fetch): Promise<void> {
  const earlier = await closedPullsLabelled(pr.repo, FACTORY_MERGED, github);
  const count = earlier.filter((number) => number !== pr.number).length + 1;
  const sampled = count % SAMPLE_EVERY === 0;
  await addLabels(pr, sampled ? [FACTORY_MERGED, SAMPLE_ME] : [FACTORY_MERGED], github);
}

export async function markFactoryMerge(
  pr: PrRef,
  github: typeof fetch,
  print: (text: string) => void,
): Promise<void> {
  try {
    await labelFactoryMerge(pr, github);
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    print(`couldn't label the merge: ${error.failure.reason}`);
  }
}
