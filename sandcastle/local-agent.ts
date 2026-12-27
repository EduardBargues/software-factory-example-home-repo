import { claudeCode } from "@ai-hero/sandcastle";
import { localSettings } from "./claude-settings/interface.ts";
import type { ClaudeSettings } from "./claude-settings/interface.ts";
import { messageOf } from "./errors.ts";

export function settingsOrExit(task: string): ClaudeSettings {
  try {
    return localSettings(task, process.env);
  } catch (error) {
    console.error(`[${task}] ${messageOf(error)}`);
    process.exit(1);
  }
}

export const localAgent = (settings: ClaudeSettings, extraArgs: string[]) =>
  claudeCode(settings.model, {
    permissionMode: settings.permissionMode,
    maxTurns: settings.maxTurns,
    extraArgs: [
      "--allowedTools",
      settings.allowedTools.join(" "),
      "--disallowedTools",
      settings.deniedTools.join(" "),
      ...extraArgs,
    ],
  });
