import { execFile } from "node:child_process";
import { promisify } from "node:util";

const CREDENTIAL = /(?:TOKEN|SECRET|PASSWORD|KEY|PAT)$/i;
const GITHUB_LOGIN = /^(?:GH|GITHUB)_(?:ENTERPRISE_)?TOKEN$/;
const LATER_STEPS_READ = /^GITHUB_(?:OUTPUT|ENV|PATH|STATE)$/;

const environmentWith = (isKept: (name: string) => boolean): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => isKept(name) || !(CREDENTIAL.test(name) || LATER_STEPS_READ.test(name)),
    ),
  ),
  // Stryker disable next-line StringLiteral: git reads any value, even an empty one, as set
  GIT_NO_REPLACE_OBJECTS: "1",
});

const withoutCredentials = (): NodeJS.ProcessEnv => environmentWith(() => false);

const withGithubLoginOnly = (): NodeJS.ProcessEnv =>
  environmentWith((name) => GITHUB_LOGIN.test(name));

export class GitError extends Error {}

const run = promisify(execFile);

const NO = 1;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

export async function git(
  checkoutFolder: string,
  args: string[],
  env = withoutCredentials(),
): Promise<string> {
  try {
    const options = { cwd: checkoutFolder, maxBuffer: MAX_OUTPUT_BYTES, env };
    return (await run("git", args, options)).stdout;
  } catch (error) {
    // Stryker disable next-line ConditionalExpression: execFile only ever rejects with an Error
    if (!(error instanceof Error)) throw error;
    // Stryker disable next-line StringLiteral: execFile's errors always carry stderr, so "" is never used
    const stderr = "stderr" in error ? String(error.stderr).trim() : "";
    throw new GitError(stderr || error.message, { cause: error });
  }
}

export async function gitOrNo(checkoutFolder: string, args: string[]): Promise<string | null> {
  try {
    return await git(checkoutFolder, args);
  } catch (error) {
    const cause = error instanceof GitError ? error.cause : undefined;
    // Stryker disable next-line ConditionalExpression,LogicalOperator: git's errors always wrap an Error
    if (cause instanceof Error && "code" in cause && cause.code === NO) return null;
    throw error;
  }
}

const GH_LOGIN = [
  "-c",
  "credential.helper=",
  "-c",
  "credential.helper=!gh auth git-credential",
] as const;

export const gitLoggedIn = (checkoutFolder: string, args: string[]): Promise<string> =>
  git(checkoutFolder, [...GH_LOGIN, ...args], withGithubLoginOnly());
