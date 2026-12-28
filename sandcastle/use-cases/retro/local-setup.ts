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

const settingsThatAreSet = (): Record<string, string> =>
  Object.fromEntries(
    Object.entries(process.env).flatMap(([name, value]) => {
      const text = value?.trim();
      return text ? [[name, text]] : [];
    }),
  );

export function readLocalSetup(settingsFile: string): LocalSetup {
  try {
    loadSettingsFile(settingsFile);
    const env = settingsThatAreSet();
    const settings = localSettings("retro", env);
    const { CLAUDE_CODE_OAUTH_TOKEN: token, ANTHROPIC_API_KEY: key } = env;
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
