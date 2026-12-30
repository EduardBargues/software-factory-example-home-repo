import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { programsWith } from "./programs.ts";
import { fail } from "./stop.ts";
import type { Terminal } from "./terminal.ts";

export function installPackages(
  engineFolder: string,
  environment: NodeJS.ProcessEnv,
  { print }: Terminal,
): void {
  const lockfile = join(engineFolder, "package-lock.json");
  if (!existsSync(lockfile)) fail(`the engine is incomplete: ${lockfile} is missing`);
  const wanted = createHash("sha256").update(readFileSync(lockfile)).digest("hex");
  const stamp = join(engineFolder, "node_modules", ".sandcastle-npm-ci-stamp");
  if (existsSync(stamp) && readFileSync(stamp, "utf8").trim() === wanted) return;

  print({ kind: "step", text: "Installing the engine's packages" });
  const programs = programsWith(environment, engineFolder);
  if (!programs.succeedsInTerminal("npm", "ci", "--omit=dev")) {
    fail(`'npm ci' failed in ${engineFolder}: see its output above, then start again`);
  }
  writeFileSync(stamp, `${wanted}\n`);
}
