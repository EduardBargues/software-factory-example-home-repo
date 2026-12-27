import { execFileSync } from "node:child_process";
import { join, posix } from "node:path";

export const PROTECTED_PATHS = [
  ".github",
  ".pre-commit-config.yaml",
  ".config",
  "CODING_STANDARDS.md",
] as const;

export const protectedOf = (paths: readonly string[]): string[] =>
  paths.filter((p) => {
    const file = posix.normalize(p.replace(/:\d+(?:-\d+)?$/, "")).replace(/\/$/, "");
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

function refusedBy(
  action: string,
  hubRoot: string,
  repoRoot: string,
  base: string,
  head: string,
  check: Check,
): string[] {
  const script = join(hubRoot, ".github", "actions", action, "check.sh");
  try {
    check(script, base, head, repoRoot);
    return [];
  } catch (err) {
    const refused = stdoutOf(err).split("\n").filter(Boolean);
    if (statusOf(err) !== 1 || refused.length === 0) throw err;
    return refused;
  }
}

export const protectedPathsTouched = (
  hubRoot: string,
  repoRoot: string,
  base: string,
  head: string,
  check: Check = realCheck,
): string[] => refusedBy("protected-paths", hubRoot, repoRoot, base, head, check);

const refusal = (did: string, refused: readonly string[]): string =>
  refused.length === 0
    ? ""
    : `the agent's commits ${did} — refusing to push:\n${refused.map((r) => `  - ${r}\n`).join("")}`;

export function pushRefusal(
  hubRoot: string,
  repoRoot: string,
  base: string,
  head: string,
  check: Check = realCheck,
): string | undefined {
  const paths = protectedPathsTouched(hubRoot, repoRoot, base, head, check);
  const settings = refusedBy("brake-settings", hubRoot, repoRoot, base, head, check);
  const message =
    refusal("touch the factory's protected paths", paths) +
    refusal("change brake settings in pyproject.toml", settings);
  return message || undefined;
}
