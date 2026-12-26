import { dirname } from "node:path";
import { checkTaskSkills } from "./task-skills/interface.ts";

process.exitCode = checkTaskSkills(dirname(import.meta.dirname), console.log);
