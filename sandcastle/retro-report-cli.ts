import { homedir } from "node:os";
import { gh } from "./gh.ts";
import { parseRetroReportRequest, runRetroReport } from "./retro/seam.ts";

const request = parseRetroReportRequest(process.argv.slice(2));
process.exitCode = runRetroReport(request, { gh, root: ".", home: homedir() });
