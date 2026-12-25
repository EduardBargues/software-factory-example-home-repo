import { homedir } from "node:os";
import { gh } from "./gh.ts";
import { retroReport } from "./retro/seam.ts";

process.exitCode = retroReport(process.argv.slice(2), { gh, root: ".", home: homedir() });
