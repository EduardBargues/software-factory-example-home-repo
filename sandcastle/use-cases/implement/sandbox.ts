import { existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync } from "node:fs";
import { join } from "node:path";
import { GitError, originUrlOf, tagOn } from "../../adapters/git/git.ts";

export type Mount = { hostPath: string; sandboxPath: string; readonly: boolean };

export type ImplementSandbox = {
  env: Record<string, string>;
  mounts: Mount[];
  setupCommand: string;
  hubCommit: string;
};

export type SandboxFolders = { checkout: string; hubFolder: string; factoryFolder: string };

export class SandboxNotPrepared extends Error {}

const HUB_HOOKS_REF = "v0";

const SETUP_COMMAND = [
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

const UNUSED_CACHE_KEPT_MS = 24 * 60 * 60 * 1000;

async function hubCommitOf(hubFolder: string): Promise<string> {
  let commit: string | null;
  let hubUrl: string;
  try {
    hubUrl = await originUrlOf(hubFolder);
    commit = await tagOn(hubFolder, hubUrl, HUB_HOOKS_REF);
  } catch (error) {
    if (!(error instanceof GitError)) throw error;
    throw new SandboxNotPrepared(`the hub can't be reached: ${error.message}`);
  }
  if (commit === null)
    throw new SandboxNotPrepared(`the hub ${hubUrl} has no tag ${HUB_HOOKS_REF}`);
  return commit;
}

function preCommitHomeFor(root: string, hubCommit: string): string {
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

export async function prepareSandbox({
  checkout,
  hubFolder,
  factoryFolder,
}: SandboxFolders): Promise<ImplementSandbox> {
  const hubCommit = await hubCommitOf(hubFolder);
  const uvPythonDir = join(factoryFolder, "sandcastle-uv-python");
  const uvCacheDir = join(factoryFolder, "sandcastle-uv-cache");
  const sandboxTmp = join(factoryFolder, "sandcastle-tmp");
  for (const d of [uvPythonDir, uvCacheDir, sandboxTmp]) mkdirSync(d, { recursive: true });
  const preCommitHome = preCommitHomeFor(join(factoryFolder, "sandcastle-precommit"), hubCommit);

  const rootPyproject = join(checkout, "pyproject.toml");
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
      FACTORY_HUB_DIR: hubFolder,
    },
    mounts: [
      ...uvWalkMounts,
      rw(uvPythonDir),
      rw(uvCacheDir),
      rw(preCommitHome),
      rw(sandboxTmp),
      { hostPath: hubFolder, sandboxPath: hubFolder, readonly: true },
    ],
    setupCommand: SETUP_COMMAND,
    hubCommit,
  };
}
