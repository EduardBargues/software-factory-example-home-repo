import { z } from "zod";
import { artifactsOf, readFromArtifact, runsOfCommit } from "../../adapters/github/actions.ts";
import type { Artifact } from "../../adapters/github/actions.ts";
import { GithubError } from "../../adapters/github/client.ts";
import { parseJson } from "./report-core.ts";

const GRADING_WORKFLOWS = [
  ".github/workflows/grade-tests.yml",
  ".github/workflows/grade-tests-caller.yml",
];
const GRADING_FILE = "test-grading.json";

const reason = z.string().regex(/\S/);

const gradingFile = z.discriminatedUnion("result", [
  z.object({
    result: z.literal("graded"),
    commit: z.string(),
    caught: z.number(),
    gaps: z.array(z.unknown()),
    files: z.array(z.object({ caught: z.number(), total: z.number() })).nullish(),
  }),
  z.object({ result: z.literal("nothing-to-grade"), commit: z.string() }),
  z.object({ result: z.literal("skipped"), commit: z.string(), reason }),
  z.object({ result: z.literal("too-big"), commit: z.string(), reason }),
]);

type GradedCommit = { repo: string; commit: string };

export type TestGrading =
  | { result: "graded"; score: number }
  | { result: "nothing-to-grade" }
  | { result: "skipped"; reason: string }
  | { result: "too-big"; reason: string };

const skipped = (why: string): TestGrading => ({ result: "skipped", reason: why });

export async function readCiGrading(
  { repo, commit }: GradedCommit,
  github: typeof fetch,
): Promise<TestGrading> {
  try {
    const found = await findGrading({ repo, commit }, github);
    if ("missing" in found) return skipped(found.missing);
    return gradingIn(await textOf(repo, found.artifact), commit);
  } catch (error) {
    if (!(error instanceof GithubError)) throw error;
    return skipped(`GitHub couldn't be read: ${error.message}`);
  }
}

function gradingIn(text: string, commit: string): TestGrading {
  const { data: grading } = gradingFile.safeParse(parseJson(text).data);
  if (!grading) return skipped("the grading can't be read");
  if (grading.commit !== commit) return skipped("it graded another commit");
  if (grading.result === "nothing-to-grade") return { result: "nothing-to-grade" };
  if (grading.result === "skipped") return skipped(grading.reason);
  if (grading.result === "too-big") return { result: "too-big", reason: grading.reason };
  const { caught, gaps, files } = grading;
  const graded = files
    ? files.reduce(
        (sum, file) => ({ caught: sum.caught + file.caught, total: sum.total + file.total }),
        { caught: 0, total: 0 },
      )
    : { caught, total: caught + gaps.length };
  const score = graded.total === 0 ? 100 : Math.floor((graded.caught * 100) / graded.total);
  return { result: "graded", score };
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
