import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const CHECK = fileURLToPath(
  new URL("../../../.github/actions/protected-paths/check.sh", import.meta.url),
);

const FOLDERS = [".github", ".config"];

const GUARDED_SO_FAR = [
  ...FOLDERS,
  ".pre-commit-config.yaml",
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
  ".gitattributes",
  ".ruff.toml",
  "ruff.toml",
  ".shellcheckrc",
  "shellcheckrc",
  "pyproject.toml",
];

const UNGUARDED = ["src/app/poll.py", ".github-notes.md", "src/my-ruff.toml", "GLOSSARY.md"];

const guardedByTheCheck = (): string[] =>
  [...readFileSync(CHECK, "utf8").matchAll(/^(?:at_root|at_any_depth|below_root)=\(([^)]*)\)/gm)]
    .flatMap(([, names = ""]) => names.split(/\s+/))
    .filter(Boolean);

function refusedByTheCheck(paths: readonly string[]): string[] {
  const repo = mkdtempSync(join(tmpdir(), "protected-paths-"));
  try {
    const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null" };
    for (const name of Object.keys(env)) {
      if (/^GIT_(?!CONFIG_GLOBAL)/.test(name)) delete env[name];
    }
    const git = (...args: string[]): string =>
      execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], {
        cwd: repo,
        encoding: "utf8",
        env,
      }).trim();
    git("init", "--quiet", "--template=");
    git("commit", "--quiet", "--allow-empty", "--message", "first");
    const base = git("rev-parse", "HEAD");
    for (const path of paths) {
      mkdirSync(dirname(join(repo, path)), { recursive: true });
      writeFileSync(join(repo, path), "");
    }
    git("add", "--all", "--force");
    git("commit", "--quiet", "--message", "change");
    const { stdout } = spawnSync("bash", [CHECK, base], { cwd: repo, encoding: "utf8", env });
    return stdout.split("\n").filter(Boolean);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
}

export type JudgedPath = { path: string; isProtected: boolean };

export function pathsTheCheckJudges(): JudgedPath[] {
  const names = [...new Set([...GUARDED_SO_FAR, ...guardedByTheCheck()])];
  const files = names.map((name) => (FOLDERS.includes(name) ? `${name}/some/file.yml` : name));
  const paths = [...files, ...files.map((file) => `src/pkg/${file}`), ...UNGUARDED];
  const refused = refusedByTheCheck(paths);
  return paths.map((path) => ({ path, isProtected: refused.includes(path) }));
}

export const OTHER_SPELLINGS: readonly JudgedPath[] = [
  { path: ".github", isProtected: true },
  { path: "./.github", isProtected: true },
  { path: ".//.github/x.yml", isProtected: true },
  { path: ".config/", isProtected: true },
  { path: "CODING_STANDARDS.md:4-9", isProtected: true },
  { path: "ruff.toml:3", isProtected: true },
  { path: "src/pyproject.toml:12", isProtected: true },
  { path: "./pyproject.toml", isProtected: false },
  { path: "src/./app.py:10-20", isProtected: false },
];
