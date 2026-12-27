import { cloudSettings } from "./claude-settings/interface.ts";
import { messageOf } from "./errors.ts";

const task = process.argv[2];
if (!task) {
  console.error("usage: claude-settings-cli.ts <task>");
  process.exit(2);
}

try {
  const settings = cloudSettings(task);
  console.log(`model=${settings.model}`);
  console.log(`permission-mode=${settings.permissionMode}`);
  console.log(`allowed-tools=${settings.allowedTools.join(" ")}`);
  console.log(`disallowed-tools=${settings.deniedTools.join(" ")}`);
  console.log(`max-turns=${settings.maxTurns}`);
} catch (error) {
  console.error(messageOf(error));
  process.exit(1);
}
