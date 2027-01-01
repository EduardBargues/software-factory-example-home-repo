import { artifactsOf, readFromArtifact, runsOfCommit } from "../../adapters/github/actions.ts";
import type { Artifact } from "../../adapters/github/actions.ts";
import { GithubError } from "../../adapters/github/client.ts";

const GRADING_WORKFLOWS = [
  ".github/workflows/grade-tests.yml",
  ".github/workflows/grade-tests-caller.yml",
];
const GRADING_FILE = "test-grading.json";

export type GradedCommit = { repo: string; commit: string };

export async function readGradingOf(
  { repo, commit }: GradedCommit,
  github: typeof fetch,
): Promise<{ text: string } | { missing: string }> {
  const found = await findGrading({ repo, commit }, github);
  if ("missing" in found) return found;
  return { text: await textOf(repo, found.artifact) };
}

async function findGrading(
  { repo, commit }: GradedCommit,
  github: typeof fetch,
): Promise<{ artifact: Artifact } | { missing: string }> {
  const commitRuns = await runsOfCommit(repo, commit, github);
  const runs = commitRuns.filter(({ workflow }) => GRADING_WORKFLOWS.includes(workflow));
  const gradings = (await artifactsOf(repo, github))
    .filter(({ name, runId }) => isGradingOf(commit, name) && runs.some(({ id }) => id === runId))
    .toSorted((a, b) => b.id - a.id);
  const artifact = gradings.find(({ expired }) => !expired);
  if (artifact) return { artifact };
  if (runs.some(({ finished }) => !finished)) return { missing: "CI hasn't finished grading" };
  if (gradings.length > 0) return { missing: "CI's grading has expired" };
  return { missing: "CI has no grading of this commit" };
}

const isGradingOf = (commit: string, artifactName: string): boolean =>
  artifactName.startsWith(`test-grading-${commit}-`);

async function textOf(repo: string, artifact: Artifact): Promise<string> {
  try {
    return await readFromArtifact(repo, artifact, GRADING_FILE);
  } catch (error) {
    if (error instanceof GithubError) throw error;
    return "";
  }
}
