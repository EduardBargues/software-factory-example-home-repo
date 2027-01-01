import { parseEnv } from "node:util";
import type { LocalCommand } from "./command-line.ts";
import { setUpCredential } from "./credential.ts";
import { withoutClaudeCredentials } from "./known-credentials.ts";
import { setUpGithubCli } from "./github-cli.ts";
import { installPackages } from "./packages.ts";
import { programsWith } from "./programs.ts";
import { readSettingsFile } from "./settings-file.ts";
import { SetupStop, refuse } from "./stop.ts";
import type { StopResult } from "./stop.ts";
import type { Terminal } from "./terminal.ts";

export type LocalSetupDependencies = Terminal & {
  nodeVersion: string;
  environment: NodeJS.ProcessEnv;
  engineFolder: string;
  settingsFile: string;
};

export type LocalSetupEnd =
  | { result: "ready"; taskEnvironment: NodeJS.ProcessEnv }
  | { result: StopResult; reason: string };

const OLDEST_NODE = 24;

function checkNode(version: string): void {
  if (Number.parseInt(version.replace("v", "")) >= OLDEST_NODE) return;
  refuse(
    `Node ${version} is too old: the local factory needs Node >= ${OLDEST_NODE}, because it runs TypeScript directly. Upgrade and start again`,
  );
}

const withSettings = (shell: NodeJS.ProcessEnv, settings: string): NodeJS.ProcessEnv => ({
  ...shell,
  ...Object.fromEntries(
    Object.entries(parseEnv(settings)).filter(([name]) => !shell[name]?.trim()),
  ),
});

async function setUp(
  command: LocalCommand,
  dependencies: LocalSetupDependencies,
): Promise<NodeJS.ProcessEnv> {
  const { nodeVersion, environment: shell, engineFolder, settingsFile } = dependencies;
  checkNode(nodeVersion);
  const settings = readSettingsFile(settingsFile);
  const environment = withoutClaudeCredentials(withSettings(shell, settings));
  const programs = programsWith(environment);
  await setUpGithubCli(programs, dependencies);
  const credential = await setUpCredential(
    { shell, settings, settingsFile, isAskedAgain: command.kind === "set-up-only" },
    programs,
    dependencies,
  );
  if (command.kind === "run") installPackages(engineFolder, environment, dependencies);
  return { ...environment, ...credential };
}

export async function setUpLocalFactory(
  command: LocalCommand,
  dependencies: LocalSetupDependencies,
): Promise<LocalSetupEnd> {
  try {
    return { result: "ready", taskEnvironment: await setUp(command, dependencies) };
  } catch (error) {
    if (!(error instanceof SetupStop)) throw error;
    return { result: error.result, reason: error.message };
  }
}
