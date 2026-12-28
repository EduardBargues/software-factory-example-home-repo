import { localSettings } from "../../claude-settings/interface.ts";
import type { ClaudeSettings } from "../../claude-settings/interface.ts";
import { messageOf } from "../../errors.ts";

export type RetroCredential =
  | { kind: "subscription-token"; token: string }
  | { kind: "api-key"; key: string };

type LocalSetup =
  | { kind: "ready"; settings: ClaudeSettings; credential: RetroCredential }
  | { kind: "refused"; reason: string };

const NO_CREDENTIAL = [
  "no Claude credential is set, and the sandbox can't use your Keychain login. Set one of these in your shell or in .sandcastle/.env:",
  "  CLAUDE_CODE_OAUTH_TOKEN, from `claude setup-token` (subscription billing)",
  "  ANTHROPIC_API_KEY (API billing)",
].join("\n");

const isMissing = (error: unknown): boolean =>
  error instanceof Error && "code" in error && error.code === "ENOENT";

function loadSettingsFile(file: string): void {
  try {
    process.loadEnvFile(file);
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
}

const SETTINGS = [
  "CLAUDE_CODE_OAUTH_TOKEN",
  "ANTHROPIC_API_KEY",
  "SANDCASTLE_RETRO_MODEL",
  "SANDCASTLE_RETRO_MAX_TURNS",
];

function dropEmptySettings(): void {
  for (const name of SETTINGS) if (!process.env[name]?.trim()) delete process.env[name];
}

export function readLocalSetup(settingsFile: string): LocalSetup {
  try {
    dropEmptySettings();
    loadSettingsFile(settingsFile);
    dropEmptySettings();
    const settings = localSettings("retro", process.env);
    const { CLAUDE_CODE_OAUTH_TOKEN: token, ANTHROPIC_API_KEY: key } = process.env;
    if (token && key) {
      const reason = "both CLAUDE_CODE_OAUTH_TOKEN and ANTHROPIC_API_KEY are set: keep only one";
      return { kind: "refused", reason };
    }
    if (token)
      return { kind: "ready", settings, credential: { kind: "subscription-token", token } };
    if (key) return { kind: "ready", settings, credential: { kind: "api-key", key } };
    return { kind: "refused", reason: NO_CREDENTIAL };
  } catch (error) {
    return { kind: "refused", reason: messageOf(error) };
  }
}
