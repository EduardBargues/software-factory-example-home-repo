import { posix } from "node:path";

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
