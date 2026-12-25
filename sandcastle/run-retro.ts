#!/usr/bin/env node

import { claudeCode, run } from "@ai-hero/sandcastle";
import { seatbelt } from "@ai-hero/sandcastle/sandboxes/seatbelt";
import { homedir } from "node:os";
import { gh } from "./gh.ts";
import { parseRetroRequest, runRetro } from "./retro/seam.ts";

const code = await runRetro(parseRetroRequest(process.argv.slice(2)), {
  gh,
  sandcastle: { run, claudeCode, seatbelt },
  env: process.env,
  loadEnvFile: (path) => process.loadEnvFile(path),
  root: ".",
  home: homedir(),
  now: () => new Date(),
  onExit: (listener) => process.on("exit", listener),
});
process.exit(code);
