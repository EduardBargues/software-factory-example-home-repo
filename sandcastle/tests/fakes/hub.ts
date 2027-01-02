import { execFileSync, spawnSync } from "node:child_process";
import type { SpawnSyncReturns } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const HUB_ROOT = dirname(dirname(dirname(dirname(fileURLToPath(import.meta.url)))));

export type FakeHub = {
  folder: string;
  url: string;
  factoryFolder: string;
  commit: string;
  moveTag: () => string;
  tag: (name: string) => void;
  branch: (name: string) => void;
  dropTag: () => void;
};

const IDENTITY = ["-c", "user.name=t", "-c", "user.email=t@example.invalid"];

const gitIn = (folder: string, ...args: string[]): string =>
  execFileSync("git", [...IDENTITY, ...args], {
    cwd: folder,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();

export function aHubClone(root: string): FakeHub {
  const url = join(root, "hub-origin");
  const folder = join(root, "hub");
  for (const made of [url, folder]) mkdirSync(made, { recursive: true });
  gitIn(url, "init", "--quiet", "--template=");
  gitIn(url, "commit", "--quiet", "--allow-empty", "--message", "first");
  gitIn(url, "tag", "v0");
  gitIn(folder, "init", "--quiet", "--template=");
  gitIn(folder, "remote", "add", "origin", url);
  for (const name of ["scripts", ".github"]) symlinkSync(join(HUB_ROOT, name), join(folder, name));
  const head = (): string => gitIn(url, "rev-parse", "HEAD");
  return {
    folder,
    url,
    factoryFolder: join(root, "factory"),
    commit: head(),
    moveTag() {
      gitIn(url, "commit", "--quiet", "--allow-empty", "--message", "next");
      gitIn(url, "tag", "--force", "v0");
      return head();
    },
    tag(name) {
      gitIn(url, "tag", name);
    },
    branch(name) {
      gitIn(url, "branch", name);
    },
    dropTag() {
      gitIn(url, "tag", "--delete", "v0");
    },
  };
}

export function lastUsedHoursAgo(path: string, hours: number): void {
  const then = new Date(Date.now() - hours * 60 * 60 * 1000);
  utimesSync(path, then, then);
}

export type SetUpSandbox = {
  repo: string;
  uvCalls: () => string[];
  setup: SpawnSyncReturns<string>;
  run: (command: string) => SpawnSyncReturns<string>;
};

export function aSandboxSetUpBy(
  root: string,
  setupCommand: string,
  env: Record<string, string>,
): SetUpSandbox {
  const bin = join(root, "sandbox-bin");
  const home = join(root, "sandbox-home");
  const repo = join(root, "sandbox-repo");
  for (const made of [bin, home, repo]) mkdirSync(made, { recursive: true });
  const log = join(home, "uv.log");
  const uv = `#!/bin/sh
printf '%s with %s\\n' "$*" "$PIP_CONFIG_FILE" >> "${log}"
case "$*" in
  "sync --locked" | "run pre-commit install-hooks") ;;
  "run pre-commit run") echo "the brakes ran" ;;
  *) echo "unexpected: uv $*" >&2; exit 1 ;;
esac
`;
  writeFileSync(join(bin, "uv"), uv, { mode: 0o755 });
  gitIn(repo, "init", "--quiet", "--template=");
  gitIn(repo, "commit", "--quiet", "--allow-empty", "--message", "first");
  const sandboxEnv = {
    ...env,
    PATH: `${bin}:${process.env.PATH}`,
    HOME: home,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.invalid",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.invalid",
  };
  const run = (command: string) =>
    spawnSync("bash", ["-c", command], { cwd: repo, env: sandboxEnv, encoding: "utf8" });
  const uvCalls = (): string[] => readFileSync(log, "utf8").split("\n").filter(Boolean);
  return { repo, uvCalls, setup: run(setupCommand), run };
}
