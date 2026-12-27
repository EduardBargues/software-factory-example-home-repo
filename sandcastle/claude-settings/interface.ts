export { cloudSettings, localSettings } from "./claude-settings.ts";

type PermissionMode = "plan" | "acceptEdits";

export type ClaudeSettings = {
  model: string;
  permissionMode: PermissionMode;
  allowedTools: readonly string[];
  deniedTools: readonly string[];
  maxTurns: number;
};
