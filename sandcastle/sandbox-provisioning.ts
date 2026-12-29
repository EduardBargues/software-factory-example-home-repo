import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const HUB_HOOKS_REF = "v0";

export const SETUP_COMMAND = [
  'TOP="$(git rev-parse --show-toplevel)"',
  'export PIP_CONFIG_FILE="$TOP/.config/pip/pip.conf"',
  "uv sync --locked",
  "uv run pre-commit install-hooks",
  '"$FACTORY_HUB_DIR/scripts/install-mutation-run.sh"',
  'HOOKS_DIR="$TOP/.factory/hooks"',
  'mkdir -p "$HOOKS_DIR"',
  `printf '%s\\n' '#!/usr/bin/env bash' 'export PIP_CONFIG_FILE="$(git rev-parse --show-toplevel)/.config/pip/pip.conf"' 'exec uv run pre-commit run' > "$HOOKS_DIR/pre-commit"`,
  'chmod +x "$HOOKS_DIR/pre-commit"',
  '"$FACTORY_HUB_DIR/scripts/install-protected-paths-hook.sh" "$HOOKS_DIR/pre-commit"',
  'git config --global core.hooksPath "$HOOKS_DIR"',
].join(" && ");

export type Git = (args: string[]) => string;

const realGit: Git = (args) =>
  execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

export function resolveHubRef(hubUrl: string, ref: string, git: Git = realGit): string {
  const wanted = `refs/tags/${ref}`;
  for (const line of git(["ls-remote", hubUrl, wanted]).split("\n")) {
    const [sha, name] = line.trim().split(/\s+/);
    if (name === wanted && sha) return sha;
  }
  throw new Error(`the hub ${hubUrl} has no tag ${ref}`);
}

const UNUSED_CACHE_KEPT_MS = 24 * 60 * 60 * 1000;

export function preCommitHomeFor(root: string, hubCommit: string): string {
  const home = join(root, hubCommit);
  mkdirSync(home, { recursive: true });
  const now = new Date();
  utimesSync(home, now, now);
  for (const entry of readdirSync(root)) {
    if (entry === hubCommit) continue;
    const path = join(root, entry);
    const lastUsed = statSync(path, { throwIfNoEntry: false })?.mtimeMs;
    if (lastUsed !== undefined && now.getTime() - lastUsed > UNUSED_CACHE_KEPT_MS) {
      rmSync(path, { recursive: true, force: true });
    }
  }
  return home;
}

export type Mount = { hostPath: string; sandboxPath: string; readonly: boolean };

export type HubSkills = { mount: Mount; args: string[] };

export function hubSkills(engineDir: string): HubSkills {
  const hubRoot = dirname(engineDir);
  return {
    mount: { hostPath: hubRoot, sandboxPath: hubRoot, readonly: true },
    args: ["--add-dir", hubRoot],
  };
}

export type Provisioning = { env: Record<string, string>; mounts: Mount[]; hubCommit: string };

export function provisionSandbox(
  repoRoot: string,
  engineDir: string,
  factoryDir: string = join(homedir(), ".factory"),
  git: Git = realGit,
): Provisioning {
  const hubUrl = git(["-C", engineDir, "remote", "get-url", "origin"]).trim();
  const hubCommit = resolveHubRef(hubUrl, HUB_HOOKS_REF, git);

  const uvPythonDir = join(factoryDir, "sandcastle-uv-python");
  const uvCacheDir = join(factoryDir, "sandcastle-uv-cache");
  const sandboxTmp = join(factoryDir, "sandcastle-tmp");
  for (const d of [uvPythonDir, uvCacheDir, sandboxTmp]) mkdirSync(d, { recursive: true });
  const preCommitHome = preCommitHomeFor(join(factoryDir, "sandcastle-precommit"), hubCommit);

  const rootPyproject = join(repoRoot, "pyproject.toml");
  const uvWalkMounts = existsSync(rootPyproject)
    ? [{ hostPath: rootPyproject, sandboxPath: rootPyproject, readonly: true }]
    : [];
  const rw = (p: string): Mount => ({ hostPath: p, sandboxPath: p, readonly: false });

  return {
    env: {
      UV_PYTHON_INSTALL_DIR: uvPythonDir,
      UV_CACHE_DIR: uvCacheDir,
      PRE_COMMIT_HOME: preCommitHome,
      TMPDIR: sandboxTmp,
      TMPPREFIX: join(sandboxTmp, "zsh"),
      FACTORY_HUB_DIR: dirname(engineDir),
    },
    mounts: [...uvWalkMounts, rw(uvPythonDir), rw(uvCacheDir), rw(preCommitHome), rw(sandboxTmp)],
    hubCommit,
  };
}
