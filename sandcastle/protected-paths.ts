import { execFileSync } from "node:child_process";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { messageOf } from "./errors.ts";

const HUB_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

export const PROTECTED_AT_ROOT: readonly string[] = [
  ".github",
  ".pre-commit-config.yaml",
  ".config",
  "CODING_STANDARDS.md",
  ".coveragerc",
  ".coveragerc.toml",
  ".gitleaks.toml",
  ".gitleaksignore",
  ".importlinter",
  ".mypy.ini",
  "mypy.ini",
  ".pytest.ini",
  "pytest.ini",
  ".pytest.toml",
  "pytest.toml",
  "setup.cfg",
  "tox.ini",
  "zizmor.yml",
  "zizmor.yaml",
];

export const PROTECTED_AT_ANY_DEPTH: readonly string[] = [
  ".gitattributes",
  ".ruff.toml",
  "ruff.toml",
  ".shellcheckrc",
  "shellcheckrc",
];

export const PROTECTED_BELOW_ROOT: readonly string[] = ["pyproject.toml"];

export const protectedOf = (paths: readonly string[]): string[] =>
  paths.filter((p) => {
    const file = posix.normalize(p.replace(/:\d+(?:-\d+)?$/, "")).replace(/\/$/, "");
    const name = posix.basename(file);
    return (
      PROTECTED_AT_ROOT.some((root) => file === root || file.startsWith(`${root}/`)) ||
      PROTECTED_AT_ANY_DEPTH.includes(name) ||
      (PROTECTED_BELOW_ROOT.includes(name) && file !== name)
    );
  });

const stdoutOf = (e: unknown): string => {
  const out: unknown = e !== null && typeof e === "object" && "stdout" in e ? e.stdout : undefined;
  return typeof out === "string" ? out : "";
};

const statusOf = (e: unknown): unknown =>
  e !== null && typeof e === "object" && "status" in e ? e.status : undefined;

function refusedBy(action: string, repoRoot: string, base: string, head: string): string[] {
  const script = join(HUB_ROOT, ".github", "actions", action, "check.sh");
  try {
    execFileSync("bash", [script, base, head], {
      cwd: repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return [];
  } catch (err) {
    const refused = stdoutOf(err).split("\n").filter(Boolean);
    if (statusOf(err) !== 1 || refused.length === 0) {
      throw new Error(
        `the ${action} check could not run, so nothing was pushed: ${messageOf(err)}`,
        {
          cause: err,
        },
      );
    }
    return refused;
  }
}

const refusal = (did: string, refused: readonly string[]): string =>
  refused.length === 0
    ? ""
    : `the agent's commits ${did} — refusing to push:\n${refused.map((r) => `  - ${r}\n`).join("")}`;

export function pushRefusal(repoRoot: string, base: string, head: string): string | undefined {
  const paths = refusedBy("protected-paths", repoRoot, base, head);
  const settings = refusedBy("brake-settings", repoRoot, base, head);
  if (paths.length === 0 && settings.length === 0) return undefined;
  return [
    refusal("touch the factory's protected paths", paths),
    refusal("change brake settings in pyproject.toml", settings),
    `  The commit(s) stay on the local branch ${head} only. Nothing was pushed`,
  ].join("");
}
