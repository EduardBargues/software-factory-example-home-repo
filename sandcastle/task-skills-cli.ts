import { dirname } from "node:path";
import { checkTaskSkills } from "./task-skills/seam.ts";

process.exitCode = checkTaskSkills(dirname(import.meta.dirname), console.log);
