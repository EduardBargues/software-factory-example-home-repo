import type { ExploreReport } from "./explore-report.ts";
import { protectedOf } from "./protected-paths.ts";
import { codeList } from "./report-core.ts";

export type HandOff = { note: string; label?: string };

export const easyCallHandOff = ({ where }: ExploreReport): HandOff => {
  const touched = protectedOf(where.map(({ path }) => path));
  if (touched.length) {
    return {
      note: `✋ **Next step:** a human has to build this: it touches a protected path (${codeList(touched)}), so implement doesn't start.`,
    };
  }
  return {
    note: "✅ **Next step:** none for you: implement starts on its own.",
    label: "agent:implement",
  };
};

export const handOffOf = (report: ExploreReport): HandOff | undefined =>
  report.verdict.value === "easy-call" ? easyCallHandOff(report) : undefined;
