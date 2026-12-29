import { claudeCode } from "@ai-hero/sandcastle";
import type { ClaudeSettings } from "./claude-settings/interface.ts";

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
