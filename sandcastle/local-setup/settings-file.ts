import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { fail, refuse } from "./stop.ts";

const OWNER_ONLY = 0o600;
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

export function readSettingsFile(settingsFile: string): string {
  try {
    return existsSync(settingsFile) ? readFileSync(settingsFile, "utf8") : "";
  } catch (error) {
    return refuse(`can't read your settings file: ${messageOf(error)}`);
  }
}

export function writeSettingsFile(settingsFile: string, text: string): void {
  try {
    if (existsSync(settingsFile)) chmodSync(settingsFile, OWNER_ONLY);
    writeFileSync(settingsFile, text, { mode: OWNER_ONLY });
  } catch (error) {
    fail(`can't save your settings file: ${messageOf(error)}`);
  }
}
