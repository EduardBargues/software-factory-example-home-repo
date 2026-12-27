import type { ExploreReport } from "./explore-report.ts";
import { protectedOf } from "./protected-paths.ts";

export type HandOff = { note: string; label?: string };

export const handOffOf = ({ verdict, where }: ExploreReport): HandOff | undefined => {
  if (verdict.value !== "easy-call") return undefined;
  const touched = protectedOf(where.map(({ path }) => path));
  if (touched.length) {
    const paths = touched.map((path) => `\`${path}\``).join(", ");
    return {
      note: `✋ **Next step:** a human has to build this: it touches a protected path (${paths}), so implement doesn't start.`,
    };
  }
  return {
    note: "✅ **Next step:** none for you: implement starts on its own.",
    label: "agent:implement",
  };
};
