import type { Verdict } from "../explore-report.ts";

export const handOffNote = (verdict: Verdict): string =>
  verdict === "easy-call" ? "\n\n✅ **Next step:** none for you: implement starts on its own." : "";

export const handOffLabels = (verdict: Verdict): string[] =>
  verdict === "easy-call" ? ["agent:implement"] : [];
