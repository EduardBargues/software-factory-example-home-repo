import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const CREDENTIAL = /(?:TOKEN|SECRET|PASSWORD|KEY|PAT)$/i;
const LATER_STEPS_READ = /^GITHUB_(?:OUTPUT|ENV|PATH|STATE)$/;

const environmentWith = (isKept: (name: string) => boolean): NodeJS.ProcessEnv => ({
  ...Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => isKept(name) || !(CREDENTIAL.test(name) || LATER_STEPS_READ.test(name)),
    ),
  ),
  GIT_NO_REPLACE_OBJECTS: "1",
});

const withoutCredentials = (): NodeJS.ProcessEnv => environmentWith(() => false);

export type PushCheck = "protected-paths" | "brake-settings";

export type PushChecked =
  | { kind: "checked"; refused: string[] }
  | { kind: "broken"; error: string };

const run = promisify(execFile);

const REFUSED = 1;

const scriptOf = (check: PushCheck): string =>
  fileURLToPath(new URL(`../../.github/actions/${check}/check.sh`, import.meta.url));

export async function checkPush(
  check: PushCheck,
  checkoutFolder: string,
  { base, head }: { base: string; head: string },
): Promise<PushChecked> {
  try {
    await run("bash", [scriptOf(check), base, head], {
      cwd: checkoutFolder,
      env: withoutCredentials(),
    });
    return { kind: "checked", refused: [] };
  } catch (error) {
    if (!(error instanceof Error && "stdout" in error && "stderr" in error)) throw error;
    const refused = String(error.stdout).split("\n").filter(Boolean);
    if ("code" in error && error.code === REFUSED && refused.length > 0) {
      return { kind: "checked", refused };
    }
    return { kind: "broken", error: String(error.stderr).trim() || error.message };
  }
}
