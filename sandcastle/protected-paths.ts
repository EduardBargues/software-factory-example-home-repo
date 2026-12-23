import { execFileSync } from "node:child_process";
import { join } from "node:path";

export const PROTECTED_PATHS = [
  ".github",
  ".pre-commit-config.yaml",
  ".config",
  "CODING_STANDARDS.md",
] as const;

export const protectedOf = (paths: readonly string[]): string[] =>
  paths.filter((p) => {
    const file = p
      .replace(/:\d+(?:-\d+)?$/, "")
      .replace(/^\.\//, "")
      .replace(/\/+$/, "");
    return PROTECTED_PATHS.some((root) => file === root || file.startsWith(`${root}/`));
  });

export type Check = (script: string, base: string, head: string, cwd: string) => string;

const realCheck: Check = (script, base, head, cwd) =>
  execFileSync("bash", [script, base, head], {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });

const stdoutOf = (e: unknown): string => {
  const out: unknown = e !== null && typeof e === "object" && "stdout" in e ? e.stdout : undefined;
  return typeof out === "string" ? out : "";
};

const statusOf = (e: unknown): unknown =>
  e !== null && typeof e === "object" && "status" in e ? e.status : undefined;

export function protectedPathsTouched(
  hubRoot: string,
  repoRoot: string,
  base: string,
  head: string,
  check: Check = realCheck,
): string[] {
  const script = join(hubRoot, ".github", "actions", "protected-paths", "check.sh");
  try {
    check(script, base, head, repoRoot);
    return [];
  } catch (err) {
    if (statusOf(err) !== 1) throw err;
    return stdoutOf(err).split("\n").filter(Boolean);
  }
}
