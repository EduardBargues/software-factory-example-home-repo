import type { Verdict } from "./explore-report.ts";

export const IMPLEMENT_STARTS = "✅ **Next step:** none for you: implement starts on its own.";

export type HandOff = { note: string; label?: string };

export const handOffOf = (verdict: Verdict): HandOff => {
  if (verdict !== "easy-call") return { note: "" };
  return { note: `\n\n${IMPLEMENT_STARTS}`, label: "agent:implement" };
};
